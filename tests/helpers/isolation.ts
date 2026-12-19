import {
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Miniflare } from "miniflare";

import cloudflareConfig from "../../cloudflare.config.ts";
import { cleanEnvironment } from "../../scripts/process.ts";
import type { WorkerEnv } from "../../worker/env.ts";

export type TestRun = {
	state: string;
	id: string;
	config: string;
	env: NodeJS.ProcessEnv;
	/** When true, retry read-only SQLite marker checks while a live Worker holds the D1 file. */
	retryMarker?: boolean;
};

type ResolvedWorkerConfig = {
	worker: {
		workersDev?: boolean;
		previewUrls?: boolean;
		domains?: string[];
		env?: Record<string, { type?: string; value?: string; id?: string; name?: string }>;
	};
};

function evaluateMode(mode: string): ResolvedWorkerConfig {
	return (
		typeof cloudflareConfig === "function"
			? cloudflareConfig({ mode, command: "dev" } as never)
			: cloudflareConfig
	) as ResolvedWorkerConfig;
}

export function assertOwnedPath(state: string, id: string): void {
	const root = resolve(".cloudflare/tests");
	if (
		!/^[a-f0-9-]{36}$/.test(id) ||
		lstatSync(root).isSymbolicLink() ||
		lstatSync(state).isSymbolicLink()
	) {
		throw new Error("Refusing unowned or symlinked test state");
	}
	if (realpathSync(root) !== root || !realpathSync(state).startsWith(root + sep)) {
		throw new Error("Test state must stay inside .cloudflare/tests");
	}
	if (readFileSync(join(state, "run-id"), "utf8") !== id) throw new Error("Test run ID mismatch");
	const walk = (path: string) => {
		for (const file of readdirSync(path, { withFileTypes: true })) {
			if (file.isSymbolicLink()) throw new Error("Test state contains a symlink");
			if (file.isDirectory()) walk(join(path, file.name));
		}
	};
	walk(state);
}

export function createTestRun(origin: string, jwks: string): TestRun {
	const prod = evaluateMode("production");
	const test = evaluateMode("test");
	const testEnv = test.worker.env ?? {};
	const prodEnv = prod.worker.env ?? {};
	const testDb = testEnv.DB;
	const prodDb = prodEnv.DB;
	if (
		testEnv.RESOURCE_ENV?.value !== "test" ||
		test.worker.domains?.length ||
		test.worker.workersDev ||
		test.worker.previewUrls ||
		JSON.stringify(test).includes('"remote":true') ||
		testDb?.type !== "d1" ||
		testDb.id !== "local-rhino-test" ||
		prodDb?.id === testDb.id
	) {
		throw new Error("Tests require exclusively local test bindings");
	}
	mkdirSync(".cloudflare/tests", { recursive: true });
	const id = crypto.randomUUID();
	const state = mkdtempSync(resolve(".cloudflare/tests", "run-"));
	writeFileSync(join(state, "run-id"), id);
	assertOwnedPath(state, id);
	const config = join(state, "test-config.json");
	writeFileSync(config, JSON.stringify({ id, origin, jwks }));
	const env = {
		...cleanEnvironment(),
		CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
		CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
		CLOUDFLARE_ENV: "test",
		RESOURCE_ENV: "test",
		RHINO_TEST_STATE: state,
		RHINO_TEST_RUN_ID: id,
		RHINO_TEST_CONFIG: config,
		RHINO_TEST_URL: origin,
		XDG_CONFIG_HOME: join(state, "config"),
		XDG_CACHE_HOME: join(state, "cache"),
		PLAYWRIGHT_BROWSERS_PATH:
			process.env.PLAYWRIGHT_BROWSERS_PATH ??
			(process.platform === "linux"
				? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "ms-playwright")
				: join(homedir(), "Library/Caches/ms-playwright")),
	};
	return { state, id, config, env };
}

function createD1Miniflare(state: string): Miniflare {
	return new Miniflare({
		resourcePersistencePath: join(state, "v3"),
		workers: [
			{
				config: {
					name: "rhino-test",
					compatibilityDate: "2026-09-25",
					manifest: {
						mainModule: "index.js",
						modules: {
							"index.js": {
								type: "esm",
								contents: 'export default { fetch() { return new Response("ok"); } };',
							},
						},
					},
					env: {
						DB: { type: "d1", id: "local-rhino-test" },
					},
				},
			},
		],
	});
}

async function executeSql(test: TestRun, sql: string): Promise<void> {
	assertOwnedPath(test.state, test.id);
	const database = new DatabaseSync(ownedDatabasePath(test.state), { timeout: 10_000 });
	try {
		database.exec(sql);
	} finally {
		database.close();
	}
}

export async function createTestWorkerEnv(
	test: TestRun,
	origin: string,
	jwks: string,
): Promise<{ env: WorkerEnv; dispose: () => Promise<void> }> {
	assertOwnedPath(test.state, test.id);
	const mf = createD1Miniflare(test.state);
	const db = (await mf.getD1Database("DB")) as unknown as D1Database;
	const env: WorkerEnv = {
		DB: db,
		ASSETS: { fetch: async () => new Response("Not Found", { status: 404 }) } as unknown as Fetcher,
		DEPLOY_REVISION: "test",
		RESOURCE_ENV: "test",
		ACCESS_ISSUER: "https://nocoo.cloudflareaccess.com",
		ACCESS_AUD: "rhino-test",
		OWNER_SUB: "rhino-local-owner",
		APP_ORIGIN: origin,
		TEST_ACCESS_JWKS: jwks,
	};
	return {
		env,
		dispose: () => mf.dispose(),
	};
}

const liveMarkerConnections = new WeakMap<TestRun, DatabaseSync>();

function ownedDatabasePath(state: string): string {
	const files = readdirSync(join(state, "v3", "d1"), {
		recursive: true,
		withFileTypes: true,
	}).filter((file) => file.isFile() && /^[a-f0-9]{64}\.sqlite$/.test(file.name));
	if (files.length !== 1 || !files[0])
		throw new Error("Expected exactly one owned D1 SQLite database");
	return join(files[0].parentPath, files[0].name);
}

function readMarkerFromDatabase(database: DatabaseSync, id: string): void {
	const rows = database.prepare("SELECT env, run_id FROM _test_marker").all();
	if (rows.length !== 1 || rows[0]?.env !== "test" || rows[0]?.run_id !== id) {
		throw new Error("Refusing database without matching _test_marker(env=test, run_id)");
	}
}

function markerDatabase(test: TestRun): DatabaseSync {
	let database = liveMarkerConnections.get(test);
	if (!database) {
		database = new DatabaseSync(ownedDatabasePath(test.state), {
			timeout: 10_000,
		});
		// Bun 1.5's node:sqlite fails with SQLITE_CANTOPEN (14) on WAL DBs opened readOnly without -shm.
		database.exec("PRAGMA query_only = ON");
		liveMarkerConnections.set(test, database);
	}
	return database;
}

export async function assertMarker(test: TestRun): Promise<void> {
	assertOwnedPath(test.state, test.id);
	if (!test.retryMarker) {
		const database = new DatabaseSync(ownedDatabasePath(test.state), {
			timeout: 10_000,
		});
		try {
			database.exec("PRAGMA query_only = ON");
			readMarkerFromDatabase(database, test.id);
		} finally {
			database.close();
		}
		return;
	}
	let lastError: unknown;
	for (let attempt = 0; attempt < 12; attempt++) {
		try {
			readMarkerFromDatabase(markerDatabase(test), test.id);
			return;
		} catch (error) {
			lastError = error;
			await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
		}
	}
	throw lastError;
}

export async function localSql(test: TestRun, sql: string): Promise<unknown> {
	await assertMarker(test);
	return executeSql(test, sql);
}

export async function initializeDatabase(test: TestRun): Promise<void> {
	assertOwnedPath(test.state, test.id);
	const mf = createD1Miniflare(test.state);
	try {
		const db = await mf.getD1Database("DB");
		await db.exec(
			`CREATE TABLE _test_marker(env TEXT NOT NULL CHECK(env='test'), run_id TEXT NOT NULL); INSERT INTO _test_marker VALUES('test','${test.id}');`,
		);
	} finally {
		await mf.dispose();
	}
	for (const file of readdirSync("migrations")
		.filter((file) => file.endsWith(".sql"))
		.sort()) {
		await assertMarker(test);
		await localSql(test, readFileSync(join("migrations", file), "utf8"));
	}
}

export async function cleanupDatabase(test: TestRun): Promise<void> {
	await assertMarker(test);
	assertOwnedPath(test.state, test.id);
	const database = liveMarkerConnections.get(test);
	if (database) {
		database.close();
		liveMarkerConnections.delete(test);
	}
	rmSync(test.state, { recursive: true });
}

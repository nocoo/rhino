import { expect, it, vi } from "bun:test";

import { version } from "../../../package.json";
import type { WorkerEnv } from "../../../worker/env";
import worker, { handleApi, handleLive } from "../../../worker/index";

function expectLiveHeaders(response: Response): void {
	expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
	expect(response.headers.get("cache-control")).toBe("no-store");
	expect(response.headers.get("x-robots-tag")).toBe("noindex");
	expect(response.headers.get("x-content-type-options")).toBe("nosniff");
}

it("returns anonymous minimal health via SELECT 1 without logging on 200", async () => {
	const first = vi.fn().mockResolvedValue({ ok: 1 });
	const prepare = vi.fn(() => ({ first }));
	const env = {
		DEPLOY_REVISION: "test",
		DB: { prepare },
	} as unknown as WorkerEnv;
	const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
	const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const request = new Request("http://127.0.0.1/api/live");
		const healthy = await worker.fetch(request, env);
		expect(healthy.status).toBe(200);
		expectLiveHeaders(healthy);
		expect(prepare).toHaveBeenCalledWith("SELECT 1 AS ok");
		const text = await healthy.text();
		expect(text.length).toBeLessThanOrEqual(4096);
		expect(JSON.parse(text)).toEqual({
			status: "ok",
			name: "rhino",
			version,
			revision: "test",
			checks: { db: "ok" },
		});
		expect(logSpy).not.toHaveBeenCalled();
		expect(infoSpy).not.toHaveBeenCalled();
		expect(errorSpy).not.toHaveBeenCalled();
	} finally {
		logSpy.mockRestore();
		infoSpy.mockRestore();
		errorSpy.mockRestore();
	}
});

it("returns sanitized 503 down on DB error or unexpected result", async () => {
	const first = vi.fn().mockRejectedValue(new Error("private database detail"));
	const env = {
		DEPLOY_REVISION: "test",
		DB: { prepare: vi.fn(() => ({ first })) },
	} as unknown as WorkerEnv;
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const failed = await handleApi(new Request("http://127.0.0.1/api/live"), env);
		expect(failed.status).toBe(503);
		expectLiveHeaders(failed);
		const failedText = await failed.text();
		expect(failedText).not.toContain("private database detail");
		expect(JSON.parse(failedText)).toEqual({
			status: "down",
			name: "rhino",
			version,
			checks: { db: "error" },
		});
		expect(errorSpy).toHaveBeenCalled();

		first.mockResolvedValue({ ok: 0 });
		const invalid = await handleLive(env);
		expect(invalid.status).toBe(503);
		expectLiveHeaders(invalid);
		expect(await invalid.json()).toEqual({
			status: "down",
			name: "rhino",
			version,
			checks: { db: "error" },
		});
	} finally {
		errorSpy.mockRestore();
	}
});

it("returns 503 down when DB binding is missing", async () => {
	const env = { DEPLOY_REVISION: "test" } as unknown as WorkerEnv;
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const response = await handleLive(env);
		expect(response.status).toBe(503);
		expectLiveHeaders(response);
		expect(await response.json()).toEqual({
			status: "down",
			name: "rhino",
			version,
			checks: { db: "error" },
		});
		expect(errorSpy).toHaveBeenCalledWith("live_check_missing_binding", "DB");
	} finally {
		errorSpy.mockRestore();
	}
});

it("returns 503 down when DB query exceeds deadline", async () => {
	const never = new Promise<never>(() => {});
	const env = {
		DEPLOY_REVISION: "test",
		DB: { prepare: vi.fn(() => ({ first: vi.fn(() => never) })) },
	} as unknown as WorkerEnv;
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const timedOut = await handleLive(env, 15);
		expect(timedOut.status).toBe(503);
		expectLiveHeaders(timedOut);
		expect(await timedOut.json()).toEqual({
			status: "down",
			name: "rhino",
			version,
			checks: { db: "error" },
		});

		const expired = await handleLive(env, 0);
		expect(expired.status).toBe(503);
		expectLiveHeaders(expired);
		expect(errorSpy).toHaveBeenCalledWith("live_check_db_failed", "live_timeout");
	} finally {
		errorSpy.mockRestore();
	}
});

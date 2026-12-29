import { version } from "../package.json";
import { API_ROUTES, ApiError } from "../src/domain/contracts";
import { authenticate } from "./auth";
import type { WorkerEnv } from "./env";
import { jsonError, jsonOk, logSafe, requireOrigin } from "./http";
import { getIdentity } from "./routes/identity";
import { deleteMeasurement, getMeasurements, putMeasurement } from "./routes/measurements";
import { getPlans, previewPlans, putPlan } from "./routes/plans";
import { getProfile, putProfile } from "./routes/profile";
import { getProgress } from "./routes/progress";
import { deleteSession, getSession, getSessions, putSession } from "./routes/sessions";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const LIVE_TIMEOUT_MS = 2_000;
const LIVE_HEADERS = {
	"Cache-Control": "no-store",
	"Content-Type": "application/json; charset=utf-8",
	"X-Content-Type-Options": "nosniff",
	"X-Robots-Tag": "noindex",
};

// Limits handler wait time against a shared deadline; does not cancel in-flight D1 queries.
async function withDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
	const remaining = deadline - Date.now();
	if (remaining <= 0) {
		throw new Error("live_timeout");
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("live_timeout")), remaining);
			}),
		]);
	} finally {
		if (timer !== undefined) {
			clearTimeout(timer);
		}
	}
}

export async function handleLive(env: WorkerEnv, timeoutMs = LIVE_TIMEOUT_MS): Promise<Response> {
	const deadline = Date.now() + timeoutMs;
	const checks: Record<string, "ok" | "error"> = {};
	let healthy = true;

	if (!env.DB) {
		checks.db = "error";
		healthy = false;
		console.error("live_check_missing_binding", "DB");
	} else {
		try {
			const row = await withDeadline(
				env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>(),
				deadline,
			);
			if (row?.ok !== 1) {
				throw new Error("unexpected_result");
			}
			checks.db = "ok";
		} catch (error) {
			checks.db = "error";
			healthy = false;
			console.error("live_check_db_failed", error instanceof Error ? error.message : String(error));
		}
	}

	return Response.json(
		healthy
			? { status: "ok", name: "rhino", version, revision: env.DEPLOY_REVISION, checks }
			: { status: "down", name: "rhino", version, checks },
		{ status: healthy ? 200 : 503, headers: LIVE_HEADERS },
	);
}

export default {
	async fetch(request: Request, env: WorkerEnv): Promise<Response> {
		const started = Date.now();
		const url = new URL(request.url);
		const requestId = request.headers.get("cf-ray") ?? crypto.randomUUID();
		const route =
			API_ROUTES.find(
				(item) =>
					item.method === request.method &&
					new RegExp(`^${item.path.replace(/:[^/]+/g, "[^/]+")}$`).test(url.pathname),
			)?.path ?? "unmatched";
		try {
			const response =
				url.pathname === "/api" || url.pathname.startsWith("/api/")
					? await handleApi(request, env, url)
					: await env.ASSETS.fetch(request);
			if (!(url.pathname === "/api/live" && request.method === "GET")) {
				logSafe({
					requestId,
					method: request.method,
					route,
					status: response.status,
					ms: Date.now() - started,
				});
			}
			return response;
		} catch (error) {
			const apiError =
				error instanceof ApiError ? error : new ApiError(500, "internal_error", "Internal error");
			logSafe({
				requestId,
				method: request.method,
				route,
				status: apiError.status,
				ms: Date.now() - started,
				code: apiError.code,
			});
			return jsonError(apiError);
		}
	},
};

export async function handleApi(
	request: Request,
	env: WorkerEnv,
	url = new URL(request.url),
): Promise<Response> {
	if (request.method === "OPTIONS") {
		throw new ApiError(405, "invalid_request", "Method not allowed");
	}
	const path = url.pathname;
	if (path === "/api/live" && request.method === "GET") {
		return handleLive(env);
	}
	const identity = await authenticate(request, env);
	if (MUTATING.has(request.method)) {
		requireOrigin(request, env.APP_ORIGIN);
	}
	if (path === "/api/identity" && request.method === "GET") {
		return jsonOk(await getIdentity(identity));
	}
	if (path === "/api/profile" && request.method === "GET") {
		return getProfile(env);
	}
	if (path === "/api/profile" && request.method === "PUT") {
		return putProfile(request, env);
	}
	if (path === "/api/measurements" && request.method === "GET") {
		return getMeasurements(url, env);
	}
	const measurementMatch = /^\/api\/measurements\/([^/]+)$/.exec(path);
	if (measurementMatch?.[1] && request.method === "PUT") {
		return putMeasurement(request, env, measurementMatch[1]);
	}
	if (measurementMatch?.[1] && request.method === "DELETE") {
		return deleteMeasurement(request, env, measurementMatch[1]);
	}
	if (path === "/api/plans" && request.method === "GET") {
		return getPlans(env);
	}
	if (path === "/api/plans/preview" && request.method === "POST") {
		return previewPlans(request);
	}
	const planMatch = /^\/api\/plans\/([^/]+)$/.exec(path);
	if (planMatch?.[1] && request.method === "PUT") {
		return putPlan(request, env, planMatch[1]);
	}
	if (path === "/api/sessions" && request.method === "GET") {
		return getSessions(url, env);
	}
	const sessionMatch = /^\/api\/sessions\/([^/]+)$/.exec(path);
	if (sessionMatch?.[1] && request.method === "GET") {
		return getSession(env, sessionMatch[1]);
	}
	if (sessionMatch?.[1] && request.method === "PUT") {
		return putSession(request, env, sessionMatch[1]);
	}
	if (sessionMatch?.[1] && request.method === "DELETE") {
		return deleteSession(request, env, sessionMatch[1]);
	}
	if (path === "/api/progress" && request.method === "GET") {
		return getProgress(url, env);
	}
	throw new ApiError(404, "not_found", "Unknown API route");
}

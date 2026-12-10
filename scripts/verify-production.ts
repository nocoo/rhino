import cloudflareConfig from "../cloudflare.config.ts";

type ResolvedConfig = {
	worker: {
		env: Record<string, { type?: string; value?: string; name?: string; id?: string }>;
	};
};

const resolved = (
	typeof cloudflareConfig === "function"
		? cloudflareConfig({ mode: "production", command: "deploy" } as never)
		: cloudflareConfig
) as ResolvedConfig;
const env = resolved.worker.env;
const database = env.DB;

if (
	env.RESOURCE_ENV?.value !== "production" ||
	!env.OWNER_SUB?.value ||
	env.TEST_ACCESS_JWKS?.value ||
	database?.type !== "d1" ||
	database.name !== "rhino" ||
	!database.id ||
	!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(database.id) ||
	database.id === "00000000-0000-0000-0000-000000000000"
) {
	throw new Error("Production owner and confirmed D1 UUID must be explicitly configured");
}

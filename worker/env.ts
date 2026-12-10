import type { ResourceEnv } from "../src/domain/contracts";

export type WorkerEnv = Omit<
	Cloudflare.Env,
	| "RESOURCE_ENV"
	| "DEPLOY_REVISION"
	| "ACCESS_ISSUER"
	| "ACCESS_AUD"
	| "OWNER_SUB"
	| "APP_ORIGIN"
	| "TEST_ACCESS_JWKS"
> & {
	RESOURCE_ENV: ResourceEnv;
	DEPLOY_REVISION: string;
	ACCESS_ISSUER: string;
	ACCESS_AUD: string;
	OWNER_SUB: string;
	APP_ORIGIN: string;
	TEST_ACCESS_JWKS: string;
};

export type AuthContext = {
	sub: string;
	mode: "local" | "access";
	email: string | null;
	accessName: string | null;
};

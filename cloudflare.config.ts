import { readFileSync } from "node:fs";

import { bindings, defineConfig } from "cf/config";

function readTestOverrides(): { origin: string; jwks: string } {
	const configPath = process.env.RHINO_TEST_CONFIG;
	if (!configPath) {
		return { origin: "http://127.0.0.1:17057", jwks: "" };
	}
	const parsed = JSON.parse(readFileSync(configPath, "utf8")) as {
		origin?: string;
		jwks?: string;
	};
	return {
		origin: parsed.origin ?? "http://127.0.0.1:17057",
		jwks: parsed.jwks ?? "",
	};
}

export default defineConfig((ctx) => {
	switch (ctx.mode) {
		case "local": {
			return {
				accountId: "d51a8fde361e4be31db17d8c56737c1f",
				worker: {
					name: "rhino-local",
					compatibilityDate: "2026-09-25",
					compatibilityFlags: ["nodejs_compat"],
					entrypoint: "worker/index.ts",
					workersDev: false,
					previewUrls: false,
					observability: {
						enabled: true,
						traces: {
							enabled: true,
						},
					},
					assets: {
						notFoundHandling: "single-page-application",
						runWorkerFirst: true,
					},
					env: {
						DEPLOY_REVISION: bindings.text("local"),
						RESOURCE_ENV: bindings.text("local"),
						ACCESS_ISSUER: bindings.text("https://nocoo.cloudflareaccess.com"),
						ACCESS_AUD: bindings.text("rhino-local"),
						OWNER_SUB: bindings.text("rhino-local-owner"),
						APP_ORIGIN: bindings.text("https://rhino.dev.hexly.ai"),
						TEST_ACCESS_JWKS: bindings.text(""),
						DB: bindings.d1({
							name: "rhino-local",
							id: "local-rhino-local",
						}),
						ASSETS: bindings.assets(),
					},
				},
			};
		}
		case "test": {
			const overrides = readTestOverrides();
			return {
				accountId: "d51a8fde361e4be31db17d8c56737c1f",
				worker: {
					name: "rhino-test",
					compatibilityDate: "2026-09-25",
					compatibilityFlags: ["nodejs_compat"],
					entrypoint: "worker/index.ts",
					workersDev: false,
					previewUrls: false,
					observability: {
						enabled: true,
						traces: {
							enabled: true,
						},
					},
					assets: {
						notFoundHandling: "single-page-application",
						runWorkerFirst: true,
					},
					env: {
						DEPLOY_REVISION: bindings.text("test"),
						RESOURCE_ENV: bindings.text("test"),
						ACCESS_ISSUER: bindings.text("https://nocoo.cloudflareaccess.com"),
						ACCESS_AUD: bindings.text("rhino-test"),
						OWNER_SUB: bindings.text("rhino-local-owner"),
						APP_ORIGIN: bindings.text(overrides.origin),
						TEST_ACCESS_JWKS: bindings.text(overrides.jwks),
						DB: bindings.d1({
							name: "rhino-test",
							id: "local-rhino-test",
						}),
						ASSETS: bindings.assets(),
					},
				},
			};
		}
		default: {
			return {
				accountId: "d51a8fde361e4be31db17d8c56737c1f",
				worker: {
					name: "rhino",
					compatibilityDate: "2026-09-25",
					compatibilityFlags: ["nodejs_compat"],
					entrypoint: "worker/index.ts",
					workersDev: false,
					previewUrls: false,
					observability: {
						enabled: true,
						traces: {
							enabled: true,
						},
					},
					assets: {
						notFoundHandling: "single-page-application",
						runWorkerFirst: true,
					},
					domains: ["rhino.hexly.ai"],
					env: {
						DEPLOY_REVISION: bindings.text("unreleased"),
						RESOURCE_ENV: bindings.text("production"),
						ACCESS_ISSUER: bindings.text("https://nocoo.cloudflareaccess.com"),
						ACCESS_AUD: bindings.text(
							"2a76fd13714fbf4b676b80a7717f31852579385065fc1e553a8b3e8c49ac44bc",
						),
						OWNER_SUB: bindings.text("455c6a6a-735c-5bc1-aeca-0ae5cf9e9692"),
						APP_ORIGIN: bindings.text("https://rhino.hexly.ai"),
						TEST_ACCESS_JWKS: bindings.text(""),
						DB: bindings.d1({
							name: "rhino",
							id: "fe36652a-9c84-485f-bae3-384f395e45ea",
						}),
						ASSETS: bindings.assets(),
					},
				},
			};
		}
	}
});

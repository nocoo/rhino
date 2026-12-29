# Rhino

Single-owner fitness planner/journal on Vite, React, `@nocoo/basalt`, Workers & D1 (`rhino.hexly.ai`).
Docs: [README](README.md) · [EN](docs/README.en.md) · [Docs](docs/README.md) · [3D](docs/05-experience-and-3d.md) · [Release](docs/08-local-and-release.md) · [L1](docs/12-l1-gate-evidence.md) · [Brand](assets/brand/README.md) · [Retrospective](Retrospective.md)

## Commands & Pitfalls

- Cloudflare CLI (`cf@1.0.0`, `cloudflare.config.ts`) + Build Output v1 (`.cloudflare/output/v1/workers/default/`): `bun run dev` (`cf dev --mode local`, `rhino.dev.hexly.ai`->`:7057`), `bun run cf:typegen` (`cf workers types`), `bun run typecheck` (`cf workers types && bun check --no-script`), `bun run check` (`fmt` + `lint` + `check`), `bun run build` (`cf build`), `bun run deploy:check` (`cf deploy --prebuilt --dry-run`), `bun run login:prod` auths Prod proxy.
- `bun run db:migrate` is local D1 only (`cf d1 migrations apply local-rhino-local --local --mode local --dir migrations`; prod CI uses D1 UUID `fe36652a-9c84-485f-bae3-384f395e45ea`); `test`=`bun test tests/unit tests/helpers` (with `tests/setup-dom.ts` jsdom preload), `test:l2`=`L3`, `test:l3`=`L4`, `gate:verify` probes `.githooks/`.
- Zero-dep Git hooks live in `.githooks/` (`git config core.hooksPath .githooks`), replacing Husky/Biome/Vitest/`tsc`.
- Rebuild 3D rig (`node assets-source/build-model.mjs`) & posters (`node assets-source/build-posters.mjs`).

## Invariants

- Chinese-first UI; sync `README.md` + `docs/README.en.md`. Keep logic in hooks/domain/SQL (never `.tsx`).
- Plans are immutable; started targets/date/tz/provenance stay immutable; version-check actuals, never infer from planned.
- `YYYY-MM-DD`, UTC, unrounded `kg`/`cm`; BMI non-diagnostic; age HR (18–64) never prescribes load or ceiling.
- Prod verifies Access RS256 iss/aud/exp/sub vs `OWNER_SUB` (blank fails closed; no email-header/auto-claim); `test` uses `TEST_ACCESS_JWKS`.
- `/api/identity` fetches `lizheng.blog` from verified JWT non-blockingly; mutations need `APP_ORIGIN` + JSON (<=256 KiB); APIs `no-store`.
- Dev gateway switches Local/E2E/Prod; Prod proxies to Access Worker (not D1), leaks no tokens, rejects stale reqs.
- Tests use `.cloudflare/tests/run-*` + `_test_marker` (never prod migrations); no remote bindings, CF creds, or daily-state resets.
- Basalt + Lucide; 1 3D viewer, default pause, cleanup, WebGL fallback; 11 preview motions never set `instructionReady=true`.
- `pipeline.yml` deploys on `main` (`deploy=true` on dispatch); Access skips `/api/live` (200/503), business routes need JWT. For `/api/live` and monitoring setup, use `system1-live`.

## Quality Exceptions

Follows `system1-quality` ([quality-slots.yml](.github/workflows/quality-slots.yml)).

- `L2`: `N/A` (`L1`/`L3`); `L1` (`bun test --coverage` + `lcov_gate.ts`, aggregate lines >=90% & functions >=90%, no BRF/BRH branches in Bun LCOV) excludes `.tsx`, Three.js, `dev/**`, `worker/env.ts` (type-only); `L3`=`test:l2`, `L4`=sharded `test:l3`.
- `bun lint` lacks Biome's CSS/HTML rules, `performance/noDelete`, and `security/noSecrets` (covered by G1 `gitleaks`).
- `tests/helpers/isolation.ts` opens D1 SQLite with `PRAGMA query_only = ON` because Bun 1.5 `node:sqlite` fails with `SQLITE_CANTOPEN (14)` on WAL DBs opened `{ readOnly: true }` without `-shm`.

## Resources & Isolation

| Lane  | State                        | Boundary                      |
| ----- | ---------------------------- | ----------------------------- |
| Dev   | `:7057`, `.cloudflare/state` | Local D1 + synthetic user     |
| Tests | `.cloudflare/tests/run-*`    | `_test_marker`, E2E, no creds |
| Prod  | `rhino.hexly.ai`             | Access `nocoo`; read-only     |

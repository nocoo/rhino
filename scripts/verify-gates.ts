import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cleanEnvironment, run } from "./process";

const root = mkdtempSync(join(tmpdir(), "rhino-gate-proof-"));
const marker = crypto.randomUUID();
writeFileSync(join(root, "run-id"), marker);
const env = { ...cleanEnvironment(), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
const command = (args: string[]) => run(args, { cwd: root, env, capture: true, timeout: 90_000 });
const write = (path: string, text: string) => writeFileSync(join(root, path), text);
const source = "export function absolute(value: number) { return value < 0 ? -value : value; }\n";
const tests =
	'import { expect, test } from "bun:test";\nimport { absolute } from "./source";\ntest("boundaries", () => {\n\texpect(absolute(-1)).toBe(1);\n\texpect(absolute(0)).toBe(0);\n\texpect(absolute(1)).toBe(1);\n});\n';
const bunfig = `[fmt]
useTabs = true
printWidth = 100
sortImports = true

[lint]
maxWarnings = 0

[lint.rules]
"bun:test/no-focused-tests" = "error"
"bun:test/no-disabled-tests" = "error"

[test]
coverageSkipTestFiles = true
coverageReporter = ["text", "lcov"]
coverageDir = "./coverage"
coveragePathIgnorePatterns = ["**/*.test.ts", "scripts/**"]
`;
const hookScript = `#!/usr/bin/env bash
set -euo pipefail
bun fmt --staged --no-script
bun lint --staged --no-script --max-warnings=0
bun run gate:l1
if ! command -v gitleaks >/dev/null 2>&1; then
  echo "gitleaks is required for pre-commit secret scanning" >&2
  exit 1
fi
gitleaks git --staged --no-banner --redact
`;

async function rejectCommit(label: string, requiredOutput?: string) {
	const before = (await command(["git", "rev-parse", "HEAD"])).trim();
	let output = "";
	try {
		await command(["git", "commit", "-m", `test: reject ${label}`]);
	} catch (error) {
		output = String(error);
	}
	if (!output || (requiredOutput && !output.includes(requiredOutput)))
		throw new Error(`Probe ${label} did not reject for expected reason: ${output}`);
	if ((await command(["git", "rev-parse", "HEAD"])).trim() !== before)
		throw new Error(`Probe ${label} advanced HEAD`);
	await command(["git", "reset", "--hard", "HEAD"]);
	console.log(`已证实拒绝：${label}`);
}

try {
	mkdirSync(join(root, "scripts"));
	mkdirSync(join(root, ".githooks"));
	mkdirSync(join(root, "tests/unit"), { recursive: true });
	for (const file of ["process.ts", "snapshot.ts", "gate-l1.ts"])
		copyFileSync(`scripts/${file}`, join(root, "scripts", file));
	copyFileSync("bun.lock", join(root, "bun.lock"));
	const manifest = JSON.parse(readFileSync("package.json", "utf8"));
	manifest.dependencies = {};
	manifest.devDependencies = {};
	manifest.scripts = {
		"gate:l1": "bun scripts/gate-l1.ts",
		"test:coverage":
			"bun test tests/unit --coverage --coverage-reporter=text --coverage-reporter=lcov --coverage-dir=coverage",
		lint: "bun lint --no-script --max-warnings=0",
		typecheck: "bun check --no-script",
	};
	write("package.json", JSON.stringify(manifest, null, "\t"));
	write("source.ts", source);
	write("tests/unit/sample.test.ts", tests.replace("./source", "../../source"));
	write("bunfig.toml", bunfig);
	write(
		"tsconfig.json",
		JSON.stringify({
			compilerOptions: {
				strict: true,
				noEmit: true,
				target: "ES2023",
				module: "ESNext",
				moduleResolution: "Bundler",
				skipLibCheck: true,
			},
			include: ["source.ts", "tests/unit/sample.test.ts"],
		}),
	);
	write(".gitignore", "node_modules/\ncoverage/\ntest-results/\n");
	write(".githooks/pre-commit", hookScript);
	await command(["chmod", "+x", ".githooks/pre-commit"]);
	await command(["git", "init", "-b", "main"]);
	await command(["git", "config", "core.hooksPath", ".githooks"]);
	await command(["git", "config", "user.name", "Rhino Gate Fixture"]);
	await command(["git", "config", "user.email", "fixture@example.test"]);
	await command(["git", "add", "."]);
	await command(["git", "commit", "-m", "test: healthy gate fixture"]);
	console.log("已证实：原生 .githooks 健康输入提交成功");
	write(
		"tests/unit/sample.test.ts",
		tests.replace("./source", "../../source").replace("toBe(1)", "toBe(9)"),
	);
	await command(["git", "add", "tests/unit/sample.test.ts"]);
	await rejectCommit("unit failure", "(fail)");
	write("source.ts", `${source}debugger;\n`);
	await command(["git", "add", "source.ts"]);
	await rejectCommit("lint error", "no-debugger");
	write("source.ts", `${source}const invalid: string = 1;\n`);
	await command(["git", "add", "source.ts"]);
	await rejectCommit("type error", "TS2322");
	write("source.ts", source.replace("-value", "value"));
	await command(["git", "add", "source.ts"]);
	write("source.ts", source);
	await rejectCommit("staged bug with unstaged fix", "(fail)");
	write(
		"tests/unit/sample.test.ts",
		tests
			.replace("./source", "../../source")
			.replace('test("boundaries"', 'test.skip("boundaries"'),
	);
	await command(["git", "add", "tests/unit/sample.test.ts"]);
	await rejectCommit("skipped required suite", "no-disabled-tests");
	write(
		"tests/unit/sample.test.ts",
		tests
			.replace("./source", "../../source")
			.replace('test("boundaries"', 'test.only("boundaries"'),
	);
	await command(["git", "add", "tests/unit/sample.test.ts"]);
	await rejectCommit("focused required test", "no-focused-tests");
	await command(["git", "rm", "tests/unit/sample.test.ts"]);
	await rejectCommit("empty required suite");
	console.log("真实 Bun 1.5 原生工具链／.githooks／暂存快照失败阻断探针完成。");
} finally {
	if (readFileSync(join(root, "run-id"), "utf8") === marker) rmSync(root, { recursive: true });
	else console.error(`Refusing fixture cleanup: marker mismatch at ${root}`);
}

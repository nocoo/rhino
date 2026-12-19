import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

import { run } from "./process";

const lcovPath = "coverage/lcov.info";
const sourceGlobs = [
	"src/domain/**/*.{ts,tsx}",
	"worker/**/*.ts",
	"src/models/**/*.{ts,tsx}",
	"src/hooks/**/*.{ts,tsx}",
	"src/features/**/*.ts",
	"src/lib/api.ts",
];
const excludeGlobs = ["**/*.d.ts", "worker/env.ts"];
const minLines = 90;
const minFunctions = 90;

mkdirSync("test-results", { recursive: true });
rmSync(lcovPath, { force: true });

await run(
	[
		"bun",
		"test",
		"tests/unit",
		"tests/helpers",
		"--coverage",
		"--coverage-reporter=text",
		"--coverage-reporter=lcov",
		"--coverage-dir=coverage",
	],
	{ timeout: 60_000 },
);

if (!existsSync(lcovPath)) {
	throw new Error(`Missing LCOV coverage report: ${lcovPath}`);
}

const norm = (path: string) => path.split(sep).join("/").replace(/^\.\//, "");
let lf = 0;
let lh = 0;
let fnf = 0;
let fnh = 0;
const covered = new Set<string>();
const baseDir = resolve(".");
let currentFile = "";

for (const rawLine of readFileSync(lcovPath, "utf8").split(/\r?\n/)) {
	const line = rawLine.trim();
	if (line.startsWith("SF:")) {
		currentFile = norm(line.slice(3));
	} else if (line.startsWith("LF:")) {
		lf += Number(line.slice(3)) || 0;
	} else if (line.startsWith("LH:")) {
		lh += Number(line.slice(3)) || 0;
	} else if (line.startsWith("FNF:")) {
		fnf += Number(line.slice(4)) || 0;
	} else if (line.startsWith("FNH:")) {
		fnh += Number(line.slice(4)) || 0;
	} else if (line === "end_of_record" && currentFile) {
		const abs = resolve(baseDir, currentFile);
		const rel = norm(relative(baseDir, abs));
		covered.add(!rel.startsWith("..") ? rel : currentFile);
		currentFile = "";
	}
}

if (covered.size === 0 || lf === 0 || fnf === 0) {
	throw new Error("LCOV report contains zero executable coverage records");
}
const linesPct = (lh / lf) * 100;
const functionsPct = (fnh / fnf) * 100;
if (linesPct < minLines) {
	throw new Error(
		`Aggregate line coverage ${linesPct.toFixed(2)}% (${lh}/${lf}) is below ${minLines}%`,
	);
}
if (functionsPct < minFunctions) {
	throw new Error(
		`Aggregate function coverage ${functionsPct.toFixed(2)}% (${fnh}/${fnf}) is below ${minFunctions}%`,
	);
}

const expand = (patterns: string[]) => {
	const files = new Set<string>();
	for (const pattern of patterns) {
		for (const match of new Bun.Glob(pattern).scanSync({ cwd: baseDir, onlyFiles: true })) {
			files.add(norm(match));
		}
	}
	return files;
};
const excluded = expand(excludeGlobs);
const missing = [...expand(sourceGlobs)]
	.sort()
	.filter((file) => !excluded.has(file) && !covered.has(file));
if (missing.length > 0) {
	throw new Error(`Unimported source files missing from coverage: ${missing.join(", ")}`);
}
console.log(
	`LCOV gate passed: lines ${linesPct.toFixed(2)}% (${lh}/${lf}), functions ${functionsPct.toFixed(2)}% (${fnh}/${fnf}), unimported 0`,
);

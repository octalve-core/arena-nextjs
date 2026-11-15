import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * The walkthrough has to be something a person could do with a mouse and a keyboard. This test reads the
 * journey source and fails if it reaches around the human-like API in tests/walkthrough/harness/fixture.ts:
 * no requests of its own, no database, no programmatic shortcuts, no skipped steps, no visibility branching.
 */
const root = path.resolve(__dirname, "../walkthrough");
const files = (dir: string): string[] =>
	fs.existsSync(dir)
		? fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
				const p = path.join(dir, e.name);
				return e.isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
			})
		: [];

const journey = [
	path.join(root, "journey.spec.ts"),
	path.join(root, "scratch.spec.ts"),
	...files(path.join(root, "flows")),
].filter(f => fs.existsSync(f));

const FORBIDDEN: [RegExp, string][] = [
	[
		/\.request\b|APIRequestContext|\brequest\.(get|post|put|patch|delete|fetch|newContext)\b/,
		"sends HTTP requests itself",
	],
	[
		/\bfetch\s*\(|\baxios\b|\bXMLHttpRequest\b|\bhttp\.request\b/,
		"sends HTTP requests itself",
	],
	[
		/\bprisma\b|from\s+["']pg["']|\bmongoose\b|\bmongodb\b|\bMongoClient\b|\bsqlite\b/,
		"touches a database",
	],
	[
		/\.skip\b|\.fixme\b|\.fail\(|test\.only|describe\.only/,
		"skips or disables steps",
	],
	[
		/\bisVisible\b|\bisHidden\b|\bisEnabled\b|\bisDisabled\b/,
		"branches on visibility instead of failing",
	],
	[/\.fill\s*\(/, "sets values without key presses (use wt.type)"],
	[
		/\.evaluate\w*\s*\(|\.\$eval\b|\.\$\$eval\b|addScriptTag|dispatchEvent/,
		"runs code in the page or fakes events",
	],
	[/\.goto\s*\(/, "navigates by address (only wt.open, once)"],
	[
		/page\.route\b|context\.route\b|\.fulfill\b|setExtraHTTPHeaders|addCookies|storageState|clearCookies/,
		"tampers with traffic or session",
	],
	[
		/localStorage|sessionStorage|indexedDB/,
		"reads or writes browser storage directly",
	],
	[
		/force:\s*true|\.check\(\{\s*force|\.dblclick\(\)\.catch/,
		"forces a click a person could not make",
	],
	[/child_process|\bexec(Sync)?\s*\(|\bspawn(Sync)?\s*\(/, "shells out"],
	[/process\.env\.(MONGO_URL|ACCESS_TOKEN_SECRET)/, "reads server secrets"],
];

describe("walkthrough guard", () => {
	it("finds the journey", () => {
		expect(journey.length).toBeGreaterThan(0);
	});

	for (const file of journey) {
		const rel = path.relative(root, file);
		const code = fs
			.readFileSync(file, "utf8")
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.replace(/(^|[^:])\/\/.*$/gm, "$1");

		it(`${rel} stays within what a person can do`, () => {
			const hits = FORBIDDEN.filter(([re]) => re.test(code)).map(
				([re, why]) => `${why} (${re})`
			);
			expect(hits).toEqual([]);
		});
	}

	it("the harness has exactly one page.goto, inside open(), guarded against a second call", () => {
		const fixture = fs.readFileSync(
			path.join(root, "harness/fixture.ts"),
			"utf8"
		);
		expect(fixture.match(/\.goto\(/g)).toHaveLength(1);
		expect(fixture).toMatch(/if \(this\.opened\)\s*throw/);
		for (const f of files(path.join(root, "harness")).filter(
			f => !f.endsWith("fixture.ts")
		))
			expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/\.goto\(/);
	});

	it("typing is real key presses at a human pace: fast, but not instant and not a paste", () => {
		const fixture = fs.readFileSync(
			path.join(root, "harness/fixture.ts"),
			"utf8"
		);
		const m = fixture.match(
			/TYPE_DELAY\s*=\s*\{\s*min:\s*(\d+),\s*max:\s*(\d+)\s*\}/
		);
		expect(m).not.toBeNull();
		const [min, max] = [Number(m![1]), Number(m![2])];
		expect(min).toBeGreaterThanOrEqual(10); // below this a person cannot type
		expect(max).toBeLessThanOrEqual(60);
		expect(fixture).toMatch(/pressSequentially\(/);
		expect(fixture).not.toMatch(/\.fill\(/);
	});

	it("records one video of one context (no retries, one worker, video on)", () => {
		const config = fs.readFileSync(
			path.resolve(__dirname, "../../playwright.walkthrough.config.ts"),
			"utf8"
		);
		expect(config).toMatch(/retries:\s*0/);
		expect(config).toMatch(/workers:\s*1/);
		expect(config).toMatch(/video:\s*\{\s*mode:\s*"on"/);
	});
});

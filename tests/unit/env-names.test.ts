import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

// ISS-0013: `REAC_APP_PROVIDER_NAME` (a typo) was read in the client, so two UI blocks never rendered.
// This keeps environment variable names honest: no legacy/typo'd prefixes in code, and every public
// variable the code reads is documented in .env.example.
const root = path.resolve(__dirname, "../..");
const walk = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
		const p = path.join(dir, e.name);
		return e.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
	});
const files = walk(path.join(root, "src")).map(f => ({
	f: path.relative(root, f),
	t: fs.readFileSync(f, "utf8"),
}));

describe("environment variable names", () => {
	it("no code reads REAC_APP_* or REACT_APP_* directly (public values are NEXT_PUBLIC_*)", () => {
		const bad = files
			.filter(
				({ f, t }) =>
					!f.endsWith("legacy-env.ts") && /process\.env\.REAC(T)?_APP_/.test(t)
			)
			.map(x => x.f);
		expect(bad).toEqual([]);
	});

	it("every NEXT_PUBLIC_* variable the code reads is documented in .env.example", () => {
		const example = fs.readFileSync(path.join(root, ".env.example"), "utf8");
		const used = new Set<string>();
		for (const { t } of files)
			for (const m of t.matchAll(/process\.env\??\.(NEXT_PUBLIC_[A-Z0-9_]+)/g))
				used.add(m[1]);
		const missing = [...used].filter(
			name => !new RegExp(`^${name}=`, "m").test(example)
		);
		expect(missing).toEqual([]);
	});
});

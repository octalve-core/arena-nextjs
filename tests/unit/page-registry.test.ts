import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const clientDir = path.resolve(__dirname, "../../src/client");
const registrySource = fs.readFileSync(
	path.join(clientDir, "shell/pageRegistry.ts"),
	"utf8"
);

const registered = [
	...registrySource.matchAll(/import\("(\.\.\/[^"]+)"\)/g),
].map(m => m[1]);

const exists = (rel: string) =>
	["", ".tsx", ".ts", "/index.tsx", "/index.ts"].some(suffix =>
		fs.existsSync(path.join(clientDir, "shell", rel + suffix))
	);

describe("pageRegistry", () => {
	it("registers pages", () => {
		expect(registered.length).toBeGreaterThan(50);
	});

	it("points every entry at a file that exists", () => {
		expect(registered.filter(rel => !exists(rel))).toEqual([]);
	});

	it("is up to date: run `pnpm gen:pages` after adding/removing a page", () => {
		const onDisk: string[] = [];
		for (const folder of ["portal", "agent", "guest"]) {
			const walk = (dir: string): string[] =>
				fs
					.readdirSync(dir, { withFileTypes: true })
					.flatMap(e =>
						e.isDirectory()
							? walk(path.join(dir, e.name))
							: /\.tsx?$/.test(e.name)
								? [path.join(dir, e.name)]
								: []
					);
			for (const file of walk(path.join(clientDir, folder))) {
				const rel = path
					.relative(clientDir, file)
					.replace(/\\/g, "/")
					.replace(/\.tsx?$/, "");
				onDisk.push(`../${rel}`);
			}
		}
		// `x.tsx` shadows `x/index.tsx` (same as the old webpack require()).
		const shadowed = (rel: string) =>
			rel.endsWith("/index") && onDisk.includes(rel.slice(0, -"/index".length));
		const missing = onDisk.filter(
			rel => !registered.includes(rel) && !shadowed(rel)
		);
		expect(missing).toEqual([]);
	});

	// WT-010: `/home` was a page for signed-in people that only redirected and that nothing linked to.
	it("has no /home page for signed-in people, and keeps the guest pages (WT-009, WT-010)", () => {
		expect(registered).not.toContain("../agent/home");
		expect(registered).not.toContain("../portal/home");
		for (const page of ["home", "about", "services", "blogs"])
			expect(registered.some(rel => rel.startsWith(`../guest/${page}`))).toBe(
				true
			);
	});
});

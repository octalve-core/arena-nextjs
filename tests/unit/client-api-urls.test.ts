import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The API is on the same origin, so axios has no absolute base URL. A request written as `api/v1/...` (no leading
 * slash) is then resolved against the page's own path: fine on /settings, but on /users/upgrade it asks for
 * /users/api/v1/upgrade and the page never gets its data. Every API address in the client must be absolute.
 */
const client = path.resolve(__dirname, "../../src/client");
const sources = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
		const full = path.join(dir, e.name);
		if (e.isDirectory()) return sources(full);
		return /\.tsx?$/.test(e.name) ? [full] : [];
	});

describe("API addresses in the client", () => {
	it("never start without a slash (they would depend on the page they are called from)", () => {
		const relative = /axios\s*\.\s*(get|post|put|patch|delete)\(\s*[`"']api\//;
		const offenders = sources(client).flatMap(file =>
			fs
				.readFileSync(file, "utf8")
				.split("\n")
				.map((line, i) => ({
					line,
					at: `${path.relative(client, file)}:${i + 1}`,
				}))
				.filter(({ line }) => !line.trim().startsWith("//"))
				.filter(({ line }, i, all) =>
					relative.test(
						line + (all[i + 1]?.line ?? "") + (all[i + 2]?.line ?? "")
					)
				)
				.map(({ at }) => at)
		);
		expect(offenders).toEqual([]);
	});
});

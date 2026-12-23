import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ADR 0015, stage 3: an integration test reaches a stored record only through `tests/support/data.ts`, so that
 * when a model moves to PostgreSQL the test files run unchanged. A test that imports a model itself is tied to
 * MongoDB, and fails here.
 */
const dir = path.resolve(__dirname, "../integration");

describe("integration tests and the stored records", () => {
	const files = fs.readdirSync(dir).filter(f => f.endsWith(".ts"));
	it("there are integration tests to check", () => {
		expect(files.length).toBeGreaterThan(20);
	});
	it("none imports a Mongoose model directly (use dataModel from tests/support/data.ts)", () => {
		const offenders = files.filter(f =>
			/(?:from\s+|import\()\s*["'](?:@\/server\/|(?:\.\.\/)+src\/server\/)models\//.test(
				fs.readFileSync(path.join(dir, f), "utf8")
			)
		);
		expect(offenders).toEqual([]);
	});
});

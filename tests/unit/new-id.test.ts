import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { ID_PATTERN, newId } from "@/server/lib/new-id";
import { isValidObjectId } from "@/server/middleware/auth";

// ADR 0015, rule 3: every row on PostgreSQL has a 24-character text id made by the application. The API's contract is
// 24-character ids, and `isValidObjectId` (src/server/middleware/auth.ts) is what the controllers check them with.
describe("newId", () => {
	it("is 24 lowercase hexadecimal characters", () => {
		for (let i = 0; i < 1000; i++) expect(newId()).toMatch(ID_PATTERN);
		expect(newId()).toHaveLength(24);
	});

	it("is accepted by mongoose and by the application's own id check", () => {
		for (let i = 0; i < 1000; i++) {
			const id = newId();
			expect(mongoose.isValidObjectId(id)).toBe(true);
			expect(mongoose.Types.ObjectId.isValid(id)).toBe(true);
			expect(isValidObjectId(id)).toBe(true);
			// it round-trips through an ObjectId unchanged (the app's check compares exactly this)
			expect(new mongoose.Types.ObjectId(id).toString()).toBe(id);
		}
	});

	it("is different every time: 100,000 ids made at once, all different", () => {
		const seen = new Set<string>();
		for (let i = 0; i < 100_000; i++) seen.add(newId());
		expect(seen.size).toBe(100_000);
	});

	it("is different even when made in the same millisecond", () => {
		const now = Date.now();
		const seen = new Set<string>();
		for (let i = 0; i < 50_000; i++) seen.add(newId(now));
		expect(seen.size).toBe(50_000);
	});

	it("starts with the time in seconds, so ids made later sort later", () => {
		const t = Date.UTC(2026, 10, 19, 12, 0, 0);
		const seconds = (id: string) => parseInt(id.slice(0, 8), 16);
		expect(seconds(newId(t))).toBe(t / 1000);
		expect(seconds(newId(t + 999))).toBe(t / 1000); // still the same second
		expect(seconds(newId(t + 1000))).toBe(t / 1000 + 1);
		const ids = [0, 1, 5, 60, 3600, 86_400].map(s => newId(t + s * 1000));
		expect([...ids].sort()).toEqual(ids);
		// the real clock: the prefix is "now" to the second
		const before = Math.floor(Date.now() / 1000);
		const real = seconds(newId());
		expect(real).toBeGreaterThanOrEqual(before);
		expect(real).toBeLessThanOrEqual(before + 1);
		// and mongoose agrees about the time inside it
		expect(new mongoose.Types.ObjectId(newId(t)).getTimestamp().getTime()).toBe(
			t
		);
	});

	it("keeps one process's random part and counts up within it", () => {
		const t = Date.now();
		const a = newId(t);
		const b = newId(t);
		expect(a.slice(8, 18)).toBe(b.slice(8, 18)); // the 5 random bytes
		const count = (id: string) => parseInt(id.slice(18), 16);
		expect((count(b) - count(a) + 0x1000000) % 0x1000000).toBe(1);
	});

	it("is refused by the id check when it is not an id (so the check is not vacuous)", () => {
		for (const bad of [
			"",
			"abc",
			newId().toUpperCase(), // the application refuses upper case, and so does the database check
			`${newId()}0`,
			newId().slice(1),
			"zzzzzzzzzzzzzzzzzzzzzzzz",
		]) {
			expect(ID_PATTERN.test(bad)).toBe(false);
			expect(isValidObjectId(bad)).toBe(false);
		}
	});
});

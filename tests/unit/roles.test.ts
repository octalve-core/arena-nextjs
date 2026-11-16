import { describe, expect, it } from "vitest";
import { seesAllRecords } from "../../src/shared/roles";

describe("who sees everyone's records", () => {
	it("includes the first agent, who is not flagged as an administrator", () => {
		expect(seesAllRecords({ privilege: "agent", isAdmin: false })).toBe(true);
	});
	it("includes an administrator", () => {
		expect(seesAllRecords({ privilege: "user", isAdmin: true })).toBe(true);
	});
	it("excludes customers of every kind and anonymous visitors", () => {
		for (const privilege of ["user", "reseller", "topuser"])
			expect(seesAllRecords({ privilege, isAdmin: false })).toBe(false);
		expect(seesAllRecords(null)).toBe(false);
		expect(seesAllRecords(undefined)).toBe(false);
	});
});

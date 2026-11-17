import { describe, expect, it } from "vitest";
import {
	isProtectedAccount,
	seesAllRecords,
	todaysSalesFilter,
} from "../../src/shared/roles";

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

describe("accounts that cannot be deleted", () => {
	it("includes the owner, who is an agent not flagged as an administrator, and every other agent", () => {
		expect(isProtectedAccount({ privilege: "agent", isAdmin: false })).toBe(
			true
		);
		expect(isProtectedAccount({ privilege: "agent", isAdmin: true })).toBe(
			true
		);
		expect(isProtectedAccount({ privilege: "superadmin" })).toBe(true);
	});
	it("excludes customers, even when flagged as administrators, and nobody", () => {
		for (const privilege of ["user", "reseller", "topuser"])
			expect(isProtectedAccount({ privilege, isAdmin: false })).toBe(false);
		expect(isProtectedAccount(null)).toBe(false);
	});
});

describe("the transactions the dashboard counts for today", () => {
	const since = "2026-11-16T00:00:00.000Z";
	it("are the whole site's for an agent, flagged as an administrator or not", () => {
		for (const isAdmin of [false, true]) {
			const f = todaysSalesFilter(
				{ _id: "owner", privilege: "agent", isAdmin },
				"live",
				since
			);
			expect(f).not.toHaveProperty("user");
			expect(f).toMatchObject({ domain: "live", status: true, code: 200 });
		}
	});
	it("are only their own for a customer", () => {
		const f = todaysSalesFilter(
			{ _id: "tunde", privilege: "reseller", isAdmin: false },
			"live",
			since
		);
		expect(f).toMatchObject({ user: "tunde", domain: "live", code: 200 });
		expect(f.createdAt).toEqual({ $gte: since });
	});
});

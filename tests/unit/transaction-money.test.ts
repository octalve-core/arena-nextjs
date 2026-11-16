import { describe, expect, it } from "vitest";
import { isCharged } from "../../src/server/lib/transaction-money";

describe("has a transaction's money been taken?", () => {
	it("follows the charged flag when there is one", () => {
		expect(isCharged({ charged: true, status: false })).toBe(true); // pending, paid for
		expect(isCharged({ charged: false, status: false })).toBe(false); // refused, refunded
		expect(isCharged({ charged: false, status: true })).toBe(false);
	});
	it("follows status for transactions written before the flag existed", () => {
		expect(isCharged({ status: true })).toBe(true);
		expect(isCharged({ status: false })).toBe(false);
		expect(isCharged({ charged: null, status: true })).toBe(true);
	});
	it("is false for nothing at all", () => {
		expect(isCharged(null)).toBe(false);
		expect(isCharged(undefined)).toBe(false);
		expect(isCharged({})).toBe(false);
	});
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ATTEMPT_KEPT_MS,
	outcomeUnknown,
	purchaseAttempt,
} from "@/client/lib/purchase-attempt";

// ISS-0071: the app sends an Idempotency-Key, so a purchase repeated after a lost answer is not bought twice.
const stored = new Map<string, string>();
beforeEach(() => {
	stored.clear();
	vi.stubGlobal("window", {
		sessionStorage: {
			getItem: (name: string) => stored.get(name) ?? null,
			setItem: (name: string, value: string) => void stored.set(name, value),
		},
	});
});
afterEach(() => vi.unstubAllGlobals());

const data = { network: "MTN", phone: "08031234567", amount: "100" };

describe("purchaseAttempt", () => {
	it("keeps the same key until the attempt ends, then makes a new one", () => {
		const first = purchaseAttempt("airtime", data);
		expect(first.key).toMatch(/^[0-9a-f]{32}$/);
		expect(purchaseAttempt("airtime", { ...data }).key).toBe(first.key);
		first.end();
		expect(purchaseAttempt("airtime", data).key).not.toBe(first.key);
	});

	it("another product or another amount is another purchase", () => {
		const { key } = purchaseAttempt("airtime", data);
		expect(purchaseAttempt("data", data).key).not.toBe(key);
		expect(purchaseAttempt("airtime", { ...data, amount: "200" }).key).not.toBe(
			key
		);
	});

	it("the order of the fields does not matter", () => {
		const { key } = purchaseAttempt("airtime", data);
		const { amount, phone, network } = data;
		expect(purchaseAttempt("airtime", { amount, phone, network }).key).toBe(
			key
		);
	});

	it("never keeps the PIN", () => {
		const { key } = purchaseAttempt("airtime", { ...data, pin: "4821" });
		expect(purchaseAttempt("airtime", { ...data, pin: "1111" }).key).toBe(key);
		expect([...stored.values()].join()).not.toContain("4821");
		expect([...stored.values()].join()).not.toContain(data.phone);
	});

	it("forgets an attempt after ten minutes", () => {
		const { key } = purchaseAttempt("airtime", data, 1_000);
		expect(
			purchaseAttempt("airtime", data, 1_000 + ATTEMPT_KEPT_MS - 1).key
		).toBe(key);
		expect(
			purchaseAttempt("airtime", data, 1_000 + ATTEMPT_KEPT_MS).key
		).not.toBe(key);
	});

	it("still works when the browser gives no storage", () => {
		vi.stubGlobal("window", undefined);
		const first = purchaseAttempt("airtime", data);
		expect(purchaseAttempt("airtime", data).key).toBe(first.key);
		first.end();
	});
});

describe("outcomeUnknown: when the next press must ask about the same purchase", () => {
	const answer = (status: number, param?: string) => ({
		response: { status, data: { error: [{ param }] } },
	});

	it("no answer, or a gateway's, settles nothing", () => {
		expect(outcomeUnknown({ message: "Network Error" })).toBe(true);
		for (const status of [502, 503, 504])
			expect(outcomeUnknown(answer(status))).toBe(true);
		expect(outcomeUnknown(answer(409, "idempotency_key"))).toBe(true);
	});

	it("any clear answer ends the attempt", () => {
		for (const status of [400, 401, 404, 429, 500])
			expect(outcomeUnknown(answer(status))).toBe(false);
		expect(outcomeUnknown(answer(409, "something_else"))).toBe(false);
	});
});

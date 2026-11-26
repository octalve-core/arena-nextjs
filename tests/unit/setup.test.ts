import { afterEach, describe, expect, it, vi } from "vitest";
import { setupAccess, SETUP_TOKEN_MIN } from "@/server/lib/setup";
import { getUniquePasscode } from "@/server/lib/api-helpers";
import {
	sameSecret,
	FailureLimiter,
	memoryCounters,
} from "@/server/lib/secret-gate";

describe("setupAccess (who may create the first agent)", () => {
	const token = "a-long-enough-setup-token";

	it("uses the token whenever SETUP_TOKEN is set, even on a developer machine", () => {
		expect(setupAccess({ SETUP_TOKEN: token, APP_ENV: "development" })).toEqual(
			{
				kind: "token",
				token,
			}
		);
		expect(
			setupAccess({ SETUP_TOKEN: ` ${token} `, NODE_ENV: "production" })
		).toEqual({ kind: "token", token });
	});

	it("refuses a token shorter than the minimum, loudly", () => {
		const short = "x".repeat(SETUP_TOKEN_MIN - 1);
		expect(setupAccess({ SETUP_TOKEN: short, APP_ENV: "development" })).toEqual(
			{
				kind: "disabled",
				reason: "token-too-short",
			}
		);
		expect(setupAccess({ SETUP_TOKEN: "x".repeat(SETUP_TOKEN_MIN) }).kind).toBe(
			"token"
		);
	});

	it("is open only on a developer machine with no token", () => {
		expect(setupAccess({ APP_ENV: "development" })).toEqual({ kind: "open" });
		expect(setupAccess({})).toEqual({ kind: "open" });
		expect(setupAccess({ APP_ENV: "development", DEV_TOOLS: "false" })).toEqual(
			{
				kind: "disabled",
				reason: "no-token",
			}
		);
	});

	it("is disabled in production and on staging without a token (first come must not be first served)", () => {
		expect(setupAccess({ NODE_ENV: "production" })).toEqual({
			kind: "disabled",
			reason: "no-token",
		});
		expect(setupAccess({ APP_ENV: "production", DEV_TOOLS: "true" }).kind).toBe(
			"disabled"
		);
		expect(
			setupAccess({
				APP_ENV: "staging",
				DEV_TOOLS: "true",
				DEV_TOOLS_TOKEN: "t",
			}).kind
		).toBe("disabled");
	});
});

describe("secret gate", () => {
	it("compares exactly, not by prefix or length", () => {
		expect(sameSecret("secret-token", "secret-token")).toBe(true);
		expect(sameSecret("secret", "secret-token")).toBe(false);
		expect(sameSecret("secret-token-extra", "secret-token")).toBe(false);
		expect(sameSecret("", "secret-token")).toBe(false);
	});

	it("blocks after the limit, per key, and a success clears it", async () => {
		const limiter = new FailureLimiter("t", 3, 60_000, memoryCounters());
		for (let i = 0; i < 3; i++) await limiter.fail("1.1.1.1");
		expect(await limiter.blocked("1.1.1.1")).toBe(true);
		expect(await limiter.blocked("2.2.2.2")).toBe(false);
		await limiter.succeed("1.1.1.1");
		expect(await limiter.blocked("1.1.1.1")).toBe(false);
	});

	it("two limiters of different scopes sharing one store do not count each other's hits", async () => {
		const store = memoryCounters();
		const a = new FailureLimiter("a", 1, 60_000, store);
		const b = new FailureLimiter("b", 1, 60_000, store);
		await a.fail("ip");
		expect(await a.blocked("ip")).toBe(true);
		expect(await b.blocked("ip")).toBe(false);
		await a.reset();
		expect(await a.blocked("ip")).toBe(false);
	});

	it("an unknown address shares one bucket instead of escaping the limit", async () => {
		const limiter = new FailureLimiter("t", 2, 60_000, memoryCounters());
		await limiter.fail(undefined as any);
		await limiter.fail("");
		expect(await limiter.blocked(undefined as any)).toBe(true);
		expect(await limiter.blocked("")).toBe(true);
		expect(await limiter.blocked("1.1.1.1")).toBe(false);
	});

	it("lets the window expire", async () => {
		vi.useFakeTimers();
		const limiter = new FailureLimiter("t", 1, 1000, memoryCounters());
		await limiter.fail("ip");
		expect(await limiter.blocked("ip")).toBe(true);
		vi.advanceTimersByTime(1001);
		expect(await limiter.blocked("ip")).toBe(false);
		vi.useRealTimers();
	});
});

// ISS-0018 (the first agent needs no BVN, everyone else does) is a CHECK on the users table: tests/postgres/schema-constraints.test.ts.

describe("ISS-0019: PINs use crypto randomness", () => {
	afterEach(() => vi.restoreAllMocks());

	it("does not call Math.random", () => {
		const spy = vi.spyOn(Math, "random");
		getUniquePasscode(10, "a");
		expect(spy).not.toHaveBeenCalled();
	});

	it("honours length and alphabet", () => {
		expect(getUniquePasscode(6)).toMatch(/^\d{6}$/);
		expect(getUniquePasscode()).toMatch(/^\d{4}$/);
		expect(getUniquePasscode(40, "a")).toMatch(/^[0-9a-zA-Z]{40}$/);
	});

	it("is not constant", () => {
		const seen = new Set(
			Array.from({ length: 50 }, () => getUniquePasscode(8))
		);
		expect(seen.size).toBeGreaterThan(45);
	});
});

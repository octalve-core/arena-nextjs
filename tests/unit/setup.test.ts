import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setupAccess, SETUP_TOKEN_MIN } from "@/server/lib/setup";
import { getUniquePasscode } from "@/server/lib/api-helpers";
import { sameSecret, FailureLimiter } from "@/server/lib/secret-gate";
import UserModel from "@/server/models/user.model";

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

	it("blocks after the limit, per key, and a success clears it", () => {
		const limiter = new FailureLimiter(3, 60_000);
		for (let i = 0; i < 3; i++) limiter.fail("1.1.1.1");
		expect(limiter.blocked("1.1.1.1")).toBe(true);
		expect(limiter.blocked("2.2.2.2")).toBe(false);
		limiter.succeed("1.1.1.1");
		expect(limiter.blocked("1.1.1.1")).toBe(false);
	});

	it("lets the window expire", () => {
		vi.useFakeTimers();
		const limiter = new FailureLimiter(1, 1000);
		limiter.fail("ip");
		expect(limiter.blocked("ip")).toBe(true);
		vi.advanceTimersByTime(1001);
		expect(limiter.blocked("ip")).toBe(false);
		vi.useRealTimers();
	});
});

describe("ISS-0018: the first agent needs no BVN, everyone else does", () => {
	const base = {
		firstName: "A",
		lastName: "B",
		email: "a@x.test",
		telephone: "08011111111",
		password: "x",
	};

	it("validates an agent without a BVN", async () => {
		await expect(
			new UserModel({ ...base, privilege: "agent" }).validate()
		).resolves.toBeUndefined();
	});

	it("still requires a BVN for a user (and by default)", async () => {
		await expect(
			new UserModel({ ...base, privilege: "user" }).validate()
		).rejects.toThrow(/bvn/);
		await expect(new UserModel(base).validate()).rejects.toThrow(/bvn/);
	});
});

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

beforeAll(() => {
	expect(UserModel).toBeDefined();
});

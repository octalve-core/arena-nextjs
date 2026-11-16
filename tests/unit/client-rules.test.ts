import { describe, expect, it } from "vitest";
import { priorityNotices } from "@/client/lib/notices";
import { transferProblem } from "@/client/lib/transfer";
import { PASSWORD_RULE, passwordProblem } from "@/client/lib/password";

describe("priorityNotices: what the 'Be informed' pop-up shows", () => {
	const incoming = [
		{ _id: "n1", priority: true, isNotifiedTo: [] },
		{ _id: "n2", priority: true, isNotifiedTo: ["tunde"] },
		{ _id: "n3", priority: false, isNotifiedTo: [] },
		{ _id: "n4", priority: true },
	];

	it("is the signed-in person's priority notifications they have not been shown", () => {
		expect(priorityNotices(incoming, "tunde").map(n => n._id)).toEqual([
			"n1",
			"n4",
		]);
		expect(priorityNotices(incoming, "ada").map(n => n._id)).toEqual([
			"n1",
			"n2",
			"n4",
		]);
	});

	it("compares ids as text (the store holds strings, the user may hold an ObjectId)", () => {
		const id = { toString: () => "tunde" };
		expect(priorityNotices(incoming, id).map(n => n._id)).toEqual(["n1", "n4"]);
	});

	it("is empty when nobody is signed in, whatever is still in the store", () => {
		expect(priorityNotices(incoming, undefined)).toEqual([]);
		expect(priorityNotices(incoming, "")).toEqual([]);
		expect(priorityNotices(undefined, "tunde")).toEqual([]);
	});
});

describe("transferProblem: what stops a wallet transfer", () => {
	const form = { type: "email", user: "ada@x.test", amount: "500" };

	it("lets a complete transfer go when the sender has no PIN", () => {
		expect(transferProblem(form, false)).toBeNull();
	});

	it("asks for the 4 digit PIN when the sender has one, and lets it go once given", () => {
		expect(transferProblem(form, true)).toEqual({
			msg: "Enter your 4 digit transaction pin",
			param: "wallet_pin",
		});
		expect(transferProblem({ ...form, pin: "12" }, true)?.param).toBe(
			"wallet_pin"
		);
		expect(transferProblem({ ...form, pin: "12a4" }, true)?.param).toBe(
			"wallet_pin"
		);
		expect(transferProblem({ ...form, pin: "1234" }, true)).toBeNull();
	});

	it("refuses no recipient and a non-positive amount first", () => {
		expect(transferProblem({ ...form, user: "  " }, false)?.param).toBe("user");
		expect(transferProblem({ ...form, amount: "0" }, false)?.param).toBe(
			"amount"
		);
		expect(transferProblem({ ...form, amount: "-5" }, true)?.param).toBe(
			"amount"
		);
		expect(transferProblem({ ...form, amount: "" }, false)?.param).toBe(
			"amount"
		);
	});
});

describe("passwordProblem: the registration form's password rule (WT-015)", () => {
	it("accepts 8 or more characters with a number and a special character, whatever the letter case", () => {
		expect(passwordProblem("lowercase1!")).toBeNull();
		expect(passwordProblem("UPPERCASE1!")).toBeNull();
		expect(passwordProblem("Abcdef1!")).toBeNull();
	});

	it("refuses a short password, or one without a number, or one without a special character", () => {
		expect(passwordProblem("Ab1!")).toBe(PASSWORD_RULE);
		expect(passwordProblem("Abcdefgh!")).toBe(PASSWORD_RULE);
		expect(passwordProblem("Abcdefg1")).toBe(PASSWORD_RULE);
		expect(passwordProblem("")).toBe(PASSWORD_RULE);
		expect(passwordProblem(undefined)).toBe(PASSWORD_RULE);
	});

	it("says only what it checks: no promise of uppercase or lowercase letters", () => {
		expect(PASSWORD_RULE).not.toMatch(/upper|lower/i);
	});
});

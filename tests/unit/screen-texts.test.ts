import { describe, expect, it } from "vitest";
import { timesLabel } from "../../src/client/lib/count";
import { customerTitle } from "../../src/client/lib/person";
import { isMembersPage, pageNameFor } from "../../src/client/shell/pageName";
import { pageRegistry } from "../../src/client/shell/pageRegistry";

describe("counts on the statistics tables (ISS-0077)", () => {
	it("writes zero out, and one in the singular", () => {
		expect(timesLabel(0)).toBe("0 times");
		expect(timesLabel(1)).toBe("1 time");
		expect(timesLabel(2)).toBe("2 times");
		expect(timesLabel(1200)).toBe("1,200 times");
	});

	it("reads a missing or unreadable count as zero", () => {
		expect(timesLabel(undefined)).toBe("0 times");
		expect(timesLabel(NaN)).toBe("0 times");
		expect(timesLabel("3")).toBe("3 times");
	});
});

describe("the title of a page about one customer (ISS-0075)", () => {
	const ada = { firstName: "Ada", lastName: "Owner" };

	it("takes the loaded customer's name before the one in the address", () => {
		expect(customerTitle("wallet history", ada, "Someone_Else")).toBe(
			"Owner Ada's wallet history"
		);
	});

	it("uses the name in the address when the customer is not loaded", () => {
		expect(customerTitle("profile", undefined, "Bello_Tunde")).toBe(
			"Bello Tunde's profile"
		);
		expect(customerTitle("profile", null, "undefined_Tunde")).toBe(
			"Tunde's profile"
		);
	});

	it("says whose it is not, rather than starting with 's", () => {
		expect(customerTitle("purchase history")).toBe("Customer purchase history");
		expect(customerTitle("purchase history", {}, "")).toBe(
			"Customer purchase history"
		);
	});
});

describe("which page an address means", () => {
	it("tells a sub-page from a value for the [id] page", () => {
		expect(pageNameFor("dashboard")).toBe("dashboard");
		expect(pageNameFor("users", "upgrade")).toBe("users/upgrade");
		expect(pageNameFor("users", "profile", "abc")).toBe("users/profile/[id]");
		expect(pageNameFor("wallets", "wallet-funding", "paystack")).toBe(
			"wallets/wallet-funding/[id]"
		);
		expect(pageNameFor("products", "data")).toBe("products/data");
		expect(pageNameFor("products", "nothing")).toBe("products/[id]");
		expect(pageNameFor("constructor", "x")).toBe("constructor/[id]");
	});

	it("asks a signed-out visitor to sign in only on pages for signed-in people (ISS-0074)", () => {
		const members = (page: string, id?: string, step?: string) =>
			isMembersPage(pageRegistry, pageNameFor(page, id, step));
		for (const [page, id, step] of [
			["dashboard"],
			["transactions"],
			["users"],
			["users", "profile", "abc"],
			["products", "airtime"],
			["wallets", "my-wallet"],
		])
			expect(members(page!, id, step), `/${page}/${id ?? ""}`).toBe(true);
		for (const page of [
			"login",
			"register",
			"forget-password",
			"about",
			"contact",
			"setup",
			"activate",
			"not-a-page",
		])
			expect(members(page), `/${page}`).toBe(false);
	});
});

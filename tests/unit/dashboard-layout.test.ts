import { describe, expect, it } from "vitest";
import { hasDashboardLayout } from "@/client/shell/layout";

describe("hasDashboardLayout (ISS-0021)", () => {
	it("gives every signed-in page the sidebar, not only /dashboard", () => {
		for (const path of [
			"/dashboard",
			"/users",
			"/users/upgrade",
			"/transactions",
			"/products/data",
			"/wallets/my-wallet",
			"/faqs",
			"/settings",
			"/documentation",
		])
			expect(hasDashboardLayout(path, true), path).toBe(true);
	});

	it("never for a signed-out visitor", () => {
		for (const path of ["/dashboard", "/users", "/login", "/"])
			expect(hasDashboardLayout(path, false), path).toBe(false);
	});

	it("not on the home path or the guest-only pages, even when signed in", () => {
		for (const path of [
			"/",
			"/login",
			"/register",
			"/activate",
			"/forget-password",
			"/setup",
			"/about",
			"/contact",
			"/services",
		])
			expect(hasDashboardLayout(path, true), path).toBe(false);
	});

	it("a page that exists for signed-in roles keeps its chrome even if a guest page shares the name", () => {
		// "/converter" is a page for signed-in roles; a guest page of the same name would not take its chrome away
		expect(hasDashboardLayout("/converter", true)).toBe(true);
	});

	it("/home exists only for guests (WT-010): signed in, it is a not-found page with no dashboard chrome", () => {
		expect(hasDashboardLayout("/home", true)).toBe(false);
	});
});

import { pageHeading } from "@/client/shell/layout";

describe("pageHeading", () => {
	it("names the page from its URL", () => {
		expect(pageHeading("/")).toBe("Home");
		expect(pageHeading("/users")).toBe("Users");
		expect(pageHeading("/products/airtime_pin")).toBe("Products: airtime pin");
		expect(pageHeading("/wallets/my-wallet")).toBe("Wallets: my wallet");
	});
});

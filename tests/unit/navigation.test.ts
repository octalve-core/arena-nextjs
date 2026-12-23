import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import coverage from "../walkthrough/coverage.json";

// Every top-level page a signed-in role has must be reachable from its menu or from a link on a page it can
// reach. Pages that nothing linked to (/controls, /administration, /reports) were invisible to users, in the
// legacy app too. This pins the menu so they cannot become orphans again.
const navUrls = (role: string) =>
	coverage.items
		.filter(i => i.kind === "nav" && i.role === role)
		.map(i => i.route);

describe("agent menu", () => {
	it("links the admin pages that exist", () => {
		const urls = navUrls("agent");
		for (const page of [
			"/controls",
			"/users",
			"/transactions",
			"/wallets",
			"/products",
		])
			expect(urls, page).toContain(page);
	});

	it("leaves out the screens that only show made-up data (ISS-0073)", () => {
		const urls = navUrls("agent");
		expect(urls).not.toContain("/administration");
		expect(urls).not.toContain("/reports");
	});

	it("every menu link leads to a registered agent page", () => {
		const registry = fs.readFileSync(
			path.resolve(__dirname, "../../src/client/shell/pageRegistry.ts"),
			"utf8"
		);
		for (const url of navUrls("agent")) {
			const page = url.split("/")[1];
			expect(registry, url).toMatch(new RegExp(`"agent/${page}(/index)?"`));
		}
	});
});

describe("hub cards are links, not clickable divs", () => {
	const src = (f: string) =>
		fs.readFileSync(path.resolve(__dirname, "../../src/client", f), "utf8");

	it("no hub or dashboard card navigates from an onClick on a non-interactive element", () => {
		for (const f of [
			"agent/controls/index.tsx",
			"agent/wallets/wallet-funding/index.tsx",
			"components/Dashboard.tsx",
		])
			expect(src(f), f).not.toMatch(
				/onClick=\{\(\) =>\s*\(?item\?\.link\s*\?\s*navigate|navigate\(item\?\.link\)|navigate\(it\?\.link\)/
			);
	});
});

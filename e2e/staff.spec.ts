import { expect, test, type Page } from "@playwright/test";
import { accessibilityFaults } from "./accessibility";

/** The staff screens (ISS-0073), with the accounts scripts/seed-dev.ts makes for them. */
test.skip(
	!process.env.E2E_DATABASE_URL,
	"needs E2E_DATABASE_URL (run: pnpm e2e:full)"
);
// these accounts are used nowhere else, so this file does not spend another file's sign-ins and calls
test.describe.configure({ mode: "serial" });

const login = async (page: Page, who: string) => {
	await page.goto("/login");
	await page
		.locator('input[name="email"]')
		.fill(`walkthrough.${who}@example.test`);
	await page.locator('input[name="password"]').fill("Walkthrough#2026");
	await page
		.getByRole("button", { name: /sign in/i })
		.first()
		.click();
	await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
};

const open = async (page: Page, path: string) => {
	await page.goto(path);
	await expect(page.locator("#app-preloader")).toBeHidden({ timeout: 15_000 });
};

/** Calls the API refused because of the person's role: a screen that asks for what it may not is a fault. */
const watchRefusals = (page: Page) => {
	const refused: string[] = [];
	page.on("response", async res => {
		if (res.status() !== 403) return;
		refused.push(`${res.request().method()} ${res.url()}`);
	});
	return refused;
};

const NOT_YOURS = "This page is not part of your role";

test("an administrator reads who may do what, and switches an employee off and on", async ({
	page,
}) => {
	await login(page, "admin");
	await open(page, "/administration");
	await expect(page.getByText("Who may do what")).toBeVisible();
	expect(await accessibilityFaults(page)).toEqual([]);

	await open(page, "/administration/employees");
	const list = page.getByRole("region", { name: "Employees" });
	const row = list.getByRole("row").filter({ hasText: "Marketing" });
	await expect(row).toContainText("Active");
	await page
		.getByRole("button", { name: "Disable Marketing Walkthrough" })
		.click();
	await page.getByRole("button", { name: "disable account" }).click();
	await expect(row).toContainText("Disabled");
	await page
		.getByRole("button", { name: "Enable Marketing Walkthrough" })
		.click();
	await page.getByRole("button", { name: "enable account" }).click();
	await expect(row).toContainText("Active");
	expect(await accessibilityFaults(page)).toEqual([]);

	await page.getByRole("button", { name: "add an employee" }).click();
	const dialog = page.getByRole("dialog", { name: "Add an employee" });
	await expect(dialog.getByLabel("Role")).toBeVisible();
	expect(await accessibilityFaults(page)).toEqual([]);
});

test("an administrator reads the sales report by day, month and year", async ({
	page,
}) => {
	await login(page, "admin");
	await open(page, "/reports");
	for (const period of ["Daily report", "Monthly report", "Yearly report"]) {
		await page.getByRole("button", { name: period }).click();
		await expect(
			page.getByRole("list", { name: "Totals" }).getByText("Amount sold")
		).toBeVisible();
	}
	expect(await accessibilityFaults(page)).toEqual([]);
});

for (const [who, label, pages, closed] of [
	[
		"support",
		"Customer support",
		["/users", "/transactions", "/notifications", "/settings"],
		["/reports", "/administration", "/controls", "/wallets"],
	],
	[
		"finance",
		"Finance",
		["/reports", "/wallets", "/wallets/approvals", "/transactions"],
		["/administration", "/controls", "/wallets/my-wallet", "/faqs"],
	],
	[
		"marketing",
		"Marketing",
		["/faqs", "/notifications"],
		["/users", "/transactions", "/reports", "/administration"],
	],
] as const)
	test(`${label} opens its own screens and no others`, async ({ page }) => {
		test.setTimeout(240_000); // many pages
		const refused = watchRefusals(page);
		await login(page, who);
		await expect(
			page.getByRole("heading", { name: label, exact: true })
		).toBeVisible();
		expect(await accessibilityFaults(page)).toEqual([]);
		for (const path of pages) {
			await open(page, path);
			await expect(page.locator("main")).not.toContainText(NOT_YOURS);
			await page.waitForLoadState("networkidle");
		}
		for (const path of closed) {
			await open(page, path);
			await expect(page.locator("main"), path).toContainText(NOT_YOURS);
		}
		expect(refused).toEqual([]);
	});

for (const [who, resets] of [
	["support", 1],
	["finance", 0],
] as const)
	test(`${who} sees a customer's profile (only support may reset)`, async ({
		page,
		request,
	}) => {
		const signedIn = await request.post("/api/v1/user/login", {
			headers: { "frontend-source": "mobile" },
			data: {
				email: `walkthrough.${who}@example.test`,
				password: "Walkthrough#2026",
			},
		});
		const found = await request.get(
			"/api/v1/user/manage-users?type=user&search=walkthrough.user@",
			{ headers: { Authorization: (await signedIn.json()).token } }
		);
		const [customer] = (await found.json()).data;

		await login(page, who);
		await open(page, `/users/profile/${customer._id}`);
		await expect(
			page.getByRole("link", { name: "walkthrough.user@example.test" })
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "reset password" })
		).toHaveCount(resets);
		expect(await accessibilityFaults(page)).toEqual([]);
	});

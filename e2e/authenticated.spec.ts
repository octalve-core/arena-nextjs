import { expect, test, type Page } from "@playwright/test";

/**
 * Full walkthrough with a real database. Needs the local Mongo + seeded accounts:
 *   pnpm e2e:full
 * (starts Mongo, seeds scripts/seed-dev.ts accounts, runs Playwright with E2E_MONGO_URL)
 */
test.skip(
	!process.env.E2E_MONGO_URL,
	"needs E2E_MONGO_URL (run: pnpm e2e:full)"
);
test.describe.configure({ mode: "serial" }); // login attempts are counted per account

const PASSWORD = "Walkthrough#2026";
const USER = "walkthrough.user@example.test";
const AGENT = "walkthrough.agent@example.test";

const login = async (page: Page, email: string) => {
	await page.goto("/login");
	await page.locator('input[name="email"]').fill(email);
	await page.locator('input[name="password"]').fill(PASSWORD);
	await page
		.getByRole("button", { name: /sign in/i })
		.first()
		.click();
	await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 });
};

/** Visit pages signed in; fail on uncaught exceptions or the 404 page. */
const tour = async (page: Page, paths: string[]) => {
	const failures: string[] = [];
	page.on("pageerror", e => failures.push(`${page.url()}: ${e.message}`));
	for (const path of paths) {
		await page.goto(path);
		await expect(page.locator("#app-preloader")).toBeHidden({
			timeout: 30_000,
		});
		await page.waitForLoadState("networkidle").catch(() => {});
		if (await page.getByText("Oh No!").isVisible())
			failures.push(`${path}: rendered the error page`);
	}
	expect(failures, failures.join("\n")).toEqual([]);
};

test.describe("API with a database", () => {
	test("login issues a token that authenticates later calls", async ({
		request,
	}) => {
		const login = await request.post("/api/v1/user/login", {
			headers: { "frontend-source": "webuser" },
			data: { email: USER, password: PASSWORD },
		});
		expect(login.status(), await login.text()).toBe(200);
		const body = await login.json();
		const token: string = body.token;
		expect(typeof token).toBe("string");

		const me = await request.get("/api/v1/user/register", {
			headers: { Authorization: token, "frontend-source": "webuser" },
		});
		expect(me.status(), await me.text()).toBe(200);
		expect(JSON.stringify(await me.json())).toContain(USER);
	});

	test("unknown account is rejected with a field-level error", async ({
		request,
	}) => {
		const res = await request.post("/api/v1/user/login", {
			data: { email: "nobody@example.test", password: PASSWORD },
		});
		expect(res.status()).toBe(400);
		expect((await res.json()).error[0]).toMatchObject({ param: "email" });
	});

	test("protected routes reject a missing/invalid token", async ({
		request,
	}) => {
		const none = await request.get("/api/v1/wallet?type=wallet");
		expect(none.status()).toBe(401);
		const bad = await request.get("/api/v1/wallet?type=wallet", {
			headers: { Authorization: "a.b.c" },
		});
		expect(bad.status()).toBe(403);
	});
});

test.describe("portal user", () => {
	test("logs in through the UI and tours the signed-in pages", async ({
		page,
	}) => {
		await login(page, USER);
		await tour(page, [
			"/dashboard",
			"/bundles",
			"/converter",
			"/faqs",
			"/notifications",
			"/settings",
			"/transactions",
			"/products/data",
			"/products/airtime",
			"/products/tv-subscriptions",
			"/products/electricity-bills",
			"/products/education",
			"/wallets/my-wallet",
			"/wallets/referral",
			"/documentation",
		]);
	});
});

test.describe("agent", () => {
	test("logs in through the UI and tours the admin views", async ({ page }) => {
		await login(page, AGENT);
		await tour(page, [
			"/dashboard",
			"/users",
			"/transactions",
			"/wallets",
			"/controls",
			"/administration",
			"/reports",
			"/faqs",
			"/notifications",
			"/settings",
		]);
	});
});

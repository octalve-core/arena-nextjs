import {
	expect,
	test,
	type APIRequestContext,
	type Page,
} from "@playwright/test";

/**
 * Full walkthrough with a real database. Needs the local Mongo + seeded accounts:
 *   pnpm e2e:full
 * (starts PostgreSQL, seeds scripts/seed-dev.ts accounts, runs Playwright with E2E_DATABASE_URL)
 */
test.skip(
	!process.env.E2E_DATABASE_URL,
	"needs E2E_DATABASE_URL (run: pnpm e2e:full)"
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

/** Table cells cut off with nothing to say so, and any cut-off number: a phone number must be whole. */
const clippedCells = (page: Page) =>
	page.evaluate(() =>
		[
			...document.querySelectorAll<HTMLElement>(
				".bland > .col, .bland ~ .row .col"
			),
		]
			.filter(
				el =>
					el.offsetParent &&
					el.scrollWidth > el.clientWidth + 1 &&
					(getComputedStyle(el).textOverflow !== "ellipsis" ||
						/^\d+$/.test(el.innerText.trim()))
			)
			.map(el => el.innerText.trim().slice(0, 40))
	);

const open = async (page: Page, path: string) => {
	await page.goto(path);
	await expect(page.locator("#app-preloader")).toBeHidden({ timeout: 30_000 });
	await page.waitForLoadState("networkidle").catch(() => {});
};

const apiSignIn = async (request: APIRequestContext, email: string) => {
	const res = await request.post("/api/v1/user/login", {
		headers: { "frontend-source": "mobile" },
		data: { email, password: PASSWORD },
	});
	return (await res.json()) as { token: string; data: { _id: string } };
};

/**
 * The API counts each person's calls by the minute (ISS-0038), a page load here makes about twenty, and the agent's
 * tour above has just made many: wait for a new minute unless most of this one is left.
 */
const waitForCallAllowance = async (page: Page, token: string) => {
	const headers = (
		await page.request.get("/api/v1/wallet/manage-wallet-balance", {
			headers: { Authorization: token },
		})
	).headers();
	if (Number(headers["ratelimit-remaining"]) < 100)
		await page.waitForTimeout((Number(headers["ratelimit-reset"]) + 1) * 1000);
};

test.describe("agent screens", () => {
	test("say whose page it is, write zero out, and fit a phone", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		const userId = (await apiSignIn(request, USER)).data._id;
		// before the browser signs in: a newer sign-in replaces the older session
		await waitForCallAllowance(page, (await apiSignIn(request, AGENT)).token);
		await login(page, AGENT);

		// ISS-0075: the address carries no name
		await open(page, `/users/purchase/${userId}`);
		await expect(
			page.getByText("User Walkthrough's purchase history")
		).toBeVisible();

		// ISS-0076
		await open(page, "/wallets/commissions");
		await expect(page.getByText("commission list is empty")).toBeVisible();
		await expect(page.getByText("undefined")).toHaveCount(0);

		// ISS-0077
		await open(page, "/wallets/manage-transactions");
		await expect(page.getByText("(0 times)").first()).toBeVisible();
		await expect(page.getByText("( times)")).toHaveCount(0);

		// ISS-0078
		await page.setViewportSize({ width: 390, height: 844 });
		await open(page, "/wallets");
		const tiles = await page
			.locator(".productCard > *")
			.evaluateAll(els =>
				els.map(el => Math.round(el.getBoundingClientRect().width))
			);
		expect(tiles.length).toBeGreaterThan(5);
		expect(new Set(tiles).size, `tile widths ${tiles}`).toBe(1);
		for (const path of [
			"/transactions",
			"/users",
			"/wallets/manage-transactions",
		]) {
			await open(page, path);
			await expect(page.locator(".bland > .col").first()).toBeVisible();
			expect(await clippedCells(page), path).toEqual([]);
			// the table scrolls, the page does not
			expect(
				await page.evaluate(
					() =>
						document.documentElement.scrollWidth -
						document.documentElement.clientWidth
				),
				path
			).toBeLessThanOrEqual(0);
		}

		// and the keyboard can scroll it
		await open(page, "/transactions");
		const table = page.getByRole("region", { name: "Transactions" });
		await table.focus();
		await page.keyboard.press("ArrowRight");
		await expect
			.poll(() => table.evaluate(el => el.scrollLeft))
			.toBeGreaterThan(0);
	});
});

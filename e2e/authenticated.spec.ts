import {
	expect,
	test,
	type APIRequestContext,
	type Locator,
	type Page,
} from "@playwright/test";
import { accessibilityFaults } from "./accessibility";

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

/** Visit pages signed in; fail on uncaught exceptions, the 404 page or an accessibility fault. */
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
		failures.push(...(await accessibilityFaults(page)));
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
		test.setTimeout(180_000); // many pages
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

test.describe("customer screens", () => {
	test("show an error with a cross, not with a picture that turns into a tick (ISS-0091)", async ({
		page,
	}) => {
		await page.route(/\/user\/login/, route =>
			route.fulfill({
				status: 400,
				json: { error: [{ msg: "Invalid password", param: "password" }] },
			})
		);
		await page.goto("/login");
		await page.locator('input[name="email"]').fill(USER);
		await page.locator('input[name="password"]').fill("not-the-password");
		await page
			.getByRole("button", { name: /sign in/i })
			.first()
			.click();
		const dialog = page.getByRole("dialog");
		await expect(dialog).toContainText("Invalid password");
		await expect(dialog.locator("img")).toHaveCount(0);
		expect(await accessibilityFaults(page)).toEqual([]);
	});

	test("never call an unconfirmed purchase a success, not even while the dialog closes (ISS-0089)", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		// the provider's part is the test's own; everything else is the real API
		await page.route(/\/direct\/network$/, route =>
			route.fulfill({ json: { data: ["MTN"] } })
		);
		await page.route(/\/airtime\/buy/, route =>
			route.fulfill({
				json: {
					msg: "MTN airtime is pending confirmation.",
					data: { _id: "1", status: false },
				},
			})
		);
		await waitForCallAllowance(page, (await apiSignIn(request, USER)).token);
		await login(page, USER);
		await open(page, "/products/airtime");
		await page.getByRole("button", { name: "buy airtime" }).click();
		await page.getByLabel("Network").selectOption("MTN");
		await page.getByPlaceholder("500").fill("100");
		await page.getByPlaceholder("08012345678").fill("08031112222");
		await page.getByRole("button", { name: "proceed" }).click();
		await page.getByRole("button", { name: "buy", exact: true }).click();

		const dialog = page
			.getByRole("dialog")
			.filter({ has: page.getByRole("heading", { name: "Pending" }) });
		await expect(dialog).toContainText("pending confirmation");
		// everything the dialog says from the click until it is gone
		const said = dialog.evaluate(
			el =>
				new Promise<string[]>(done => {
					const texts = new Set<string>();
					const look = () => {
						if (!el.isConnected) return done([...texts]);
						texts.add(el.textContent ?? "");
						requestAnimationFrame(look);
					};
					look();
				})
		);
		await dialog.getByRole("button", { name: "close", exact: true }).click();
		expect(await said).toEqual([
			"PendingMTN airtime is pending confirmation.close",
		]);
	});
});

/** Open each form from its button and check it; the check sees a dialog only while it is open. */
const checkForms = async (page: Page, forms: string[]) => {
	const failures: string[] = [];
	for (const name of forms) {
		await page
			.locator("main")
			.getByRole("button", { name, exact: true })
			.click();
		await expect(page.getByRole("dialog")).toBeVisible();
		for (const fault of await accessibilityFaults(page))
			failures.push(`"${name}" ${fault}`);
		await page.getByRole("button", { name: "Go back" }).click();
		await expect(page.getByRole("dialog")).toHaveCount(0);
	}
	expect(failures, failures.join("\n")).toEqual([]);
};

test.describe("forms (ISS-0090)", () => {
	test("a customer's have a name on every box, and a network can be picked with the keyboard", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		await page.route(/\/direct\/network$/, route =>
			route.fulfill({
				json: {
					data: ["MTN", "GLO"].map(name => ({
						name,
						image: { url: "/Assets/avatar3.png", name },
					})),
				},
			})
		);
		await waitForCallAllowance(page, (await apiSignIn(request, USER)).token);
		await login(page, USER);
		for (const [path, form] of [
			["/products/data", "buy data"],
			["/products/tv-subscriptions", "subscribe"],
			["/products/electricity-bills", "pay bills"],
			["/products/education", "education"],
			["/products/airtime", "buy airtime"],
		]) {
			await open(page, path);
			await checkForms(page, [form]);
		}

		await page.getByRole("button", { name: "buy airtime" }).click();
		const glo = page
			.getByRole("group", { name: "Network" })
			.getByRole("button", { name: "GLO" });
		await glo.focus();
		await page.keyboard.press("Enter");
		await expect(glo).toHaveAttribute("aria-pressed", "true");
		await expect(glo).toHaveCSS("border-top-width", "1px"); // and one sees which it is
		await page.getByText("Phone number", { exact: true }).click(); // reaches its box
		await page.keyboard.type("08031112222");
		await expect(page.getByLabel("Phone number")).toHaveValue("08031112222");
	});

	test("an agent's have a name on every box", async ({ page, request }) => {
		test.setTimeout(180_000); // room for the wait below
		await waitForCallAllowance(page, (await apiSignIn(request, AGENT)).token);
		await login(page, AGENT);
		await open(page, "/transactions/add");
		await checkForms(page, [
			"airtime",
			"data",
			"cables",
			"electricity",
			"education",
		]);
		for (const [path, form] of [
			["/products/data", "add new data"],
			["/products/education", "create education"],
			["/controls/bonus", "give bonus"],
			["/notifications", "send notification"],
		]) {
			await open(page, path);
			await checkForms(page, [form]);
		}
	});
});

/** Close the open dialog from the keyboard. */
const closeDialog = async (page: Page) => {
	const dialog = page.getByRole("dialog");
	await dialog
		.getByRole("button", { name: /^(go back|close)$/i })
		.first()
		.press("Enter");
	await expect(dialog).toHaveCount(0);
};

/** Open something with Enter or Space alone, and close it again. */
const pressAndClose = async (
	page: Page,
	button: Locator,
	key: "Enter" | "Space",
	says: string | RegExp
) => {
	await button.focus();
	await expect(button).toBeFocused(); // nothing but a real control takes the focus
	await page.keyboard.press(key);
	await expect(page.getByRole("dialog")).toContainText(says);
	expect(await accessibilityFaults(page)).toEqual([]);
	await closeDialog(page);
	await expect(button).toBeFocused(); // one goes on from where one was
};

test.describe("rows, tiles and pictures without a mouse (ISS-0093)", () => {
	const purchase = {
		_id: "1".padStart(24, "0"),
		item_id: "T1",
		type: "airtime",
		status: false,
		createdAt: "2026-12-24T09:00:00.000Z",
		properties: {
			network: "MTN",
			phone: "08031112222",
			amount: 100,
			resData: { code: 400 },
		},
	};
	const answer = (data: unknown[]) => ({
		json: { data, paginate: { total: data.length, limit: 100 } },
	});

	test("a password can be shown", async ({ page }) => {
		await page.goto("/login");
		const box = page.locator('input[name="password"]');
		await box.fill("secret");
		await box.press("Tab");
		await expect(
			page.getByRole("button", { name: "Show password" })
		).toBeFocused();
		await page.keyboard.press("Space");
		await expect(box).toHaveAttribute("type", "text");
		await page.keyboard.press("Enter");
		await expect(box).toHaveAttribute("type", "password");
		await expect(page).toHaveURL(/\/login$/); // it did not send the form
	});

	test("a customer opens a pocket of the wallet and a purchase", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		// the list is the test's own; everything else is the real API
		await page.route(/\/api\/v1\/transactions(\/data)?\?/, route =>
			route.fulfill(answer([purchase]))
		);
		await waitForCallAllowance(page, (await apiSignIn(request, USER)).token);
		await login(page, USER);
		await open(page, "/wallets/my-wallet");
		await pressAndClose(
			page,
			page.getByRole("button", { name: /Bonus$/ }),
			"Space",
			"move bonus to main wallet"
		);

		await open(page, "/transactions");
		const row = page.getByRole("button", { name: "1: show transaction T1" });
		await pressAndClose(page, row, "Enter", /transaction details/i);
		await page.getByText("08031112222").click(); // and the mouse as before
		await expect(page.getByRole("dialog")).toContainText(
			/transaction details/i
		);
		await closeDialog(page);

		await page.getByRole("button", { name: "Previous page" }).focus();
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(/\/wallets\/my-wallet$/);
	});

	test("an agent opens a purchase without ticking it, and ticks it without opening it", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		await page.route(/\/api\/v1\/transactions\?type=all/, route =>
			route.fulfill(answer([purchase]))
		);
		await waitForCallAllowance(page, (await apiSignIn(request, AGENT)).token);
		await login(page, AGENT);
		await open(page, "/transactions");
		const tick = page.getByRole("checkbox", { name: "Select transaction T1" });
		await tick.focus();
		await page.keyboard.press("Space");
		await expect(tick).toBeChecked();
		await tick.click();
		await expect(tick).not.toBeChecked();
		await expect(page.getByRole("dialog")).toHaveCount(0);

		await tick.press("Tab");
		const row = page.getByRole("button", { name: "1: show transaction T1" });
		await expect(row).toBeFocused();
		await pressAndClose(page, row, "Enter", /transaction details/i);
		await expect(tick).not.toBeChecked();
	});
});

test.describe("agent", () => {
	test("logs in through the UI and tours the admin views", async ({ page }) => {
		test.setTimeout(180_000); // many pages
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
	for (const [path, needed] of [
		["wallet/manage-wallet-balance", 100], // of 120
		["usecase", 50], // of 60
	] as const) {
		const headers = (
			await page.request.get(`/api/v1/${path}`, {
				headers: { Authorization: token },
			})
		).headers();
		if (Number(headers["ratelimit-remaining"]) < needed)
			await page.waitForTimeout(
				(Number(headers["ratelimit-reset"]) + 1) * 1000
			);
	}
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

	test("keep the whole list when a row is ticked or the list gets shorter (ISS-0080)", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		const row = (n: number) => ({
			_id: String(n).padStart(24, "0"),
			item_id: `T${n}`,
			type: "airtime",
			status: false,
			createdAt: "2026-12-24T09:00:00.000Z",
			properties: {
				network: "MTN",
				amount: 100,
				mobile_number: `080000000${String(n).padStart(2, "0")}`,
				resData: { code: 400 },
			},
		});
		const all = Array.from({ length: 25 }, (_, i) => row(i + 1));
		// the list is the test's own; everything else is the real API
		await page.route(/\/api\/v1\/transactions\?type=all/, route => {
			const data = route.request().url().includes("search=")
				? all.slice(0, 3)
				: all;
			return route.fulfill({
				json: { data, paginate: { total: data.length, limit: 100 } },
			});
		});
		await waitForCallAllowance(page, (await apiSignIn(request, AGENT)).token);
		await login(page, AGENT);
		await open(page, "/transactions");

		const rows = page.getByRole("checkbox", { name: /^Select transaction/ });
		const pages = page.getByRole("button", { name: /^Page \d+$/ });
		await expect(rows).toHaveCount(10);
		await expect(pages).toHaveCount(3);

		await rows.first().check();
		await expect(
			page.getByRole("button", { name: "fail selected" })
		).toBeVisible();
		await expect(pages).toHaveCount(3);
		expect(await accessibilityFaults(page)).toEqual([]);

		await page.getByRole("button", { name: "Page 3" }).click();
		await expect(rows).toHaveCount(5);
		await expect(
			page.getByRole("checkbox", { name: "Select transaction T25" })
		).toBeVisible();

		const search = page.getByPlaceholder("Type here to search");
		await search.fill("T1");
		await expect(rows).toHaveCount(3);
		await expect(pages).toHaveCount(1);

		// ISS-0083: emptied with the keyboard, not with its X
		await search.press("Backspace");
		await search.press("Backspace");
		await expect(rows).toHaveCount(10);
		await expect(pages).toHaveCount(3);

		// ISS-0095: deleting what is ticked asks first
		let deleted: string[] | undefined;
		await page.route(/\/transactions\/mark-delete$/, route => {
			deleted = route.request().postDataJSON().id;
			return route.fulfill({ json: { msg: "Deleted" } });
		});
		await rows.first().check();
		const ask = page.getByRole("button", { name: "delete selected" });
		await ask.click();
		const dialog = page.getByRole("dialog", { name: "Delete 1 transaction?" });
		expect(await accessibilityFaults(page)).toEqual([]);
		await dialog.getByRole("button", { name: "Cancel" }).click();
		await expect(dialog).toBeHidden();
		expect(deleted).toBeUndefined();
		await ask.click();
		await dialog.getByRole("button", { name: "delete", exact: true }).click();
		await expect(dialog).toBeHidden();
		expect(deleted).toEqual([row(1)._id]);
	});

	test("show what a purchase says now, and one's own purchases by month (ISS-0082)", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		let code = 400; // the provider has not answered yet
		const purchase = (n: number) => ({
			_id: String(n).padStart(24, "0"),
			item_id: `T${n}`,
			type: "airtime",
			status: false,
			createdAt: "2026-12-24T09:00:00.000Z",
			properties: { network: "MTN", amount: 100, resData: { code } },
		});
		const answer = (data: unknown[]) => ({
			json: { data, paginate: { total: data.length, limit: 100 } },
		});
		// the lists are the test's own; everything else is the real API
		await page.route(/\/api\/v1\/transactions\?type=all/, route =>
			route.fulfill(answer([purchase(1), purchase(2)]))
		);
		await page.route(/\/api\/v1\/transactions\/data\?type=all/, route =>
			route.fulfill(
				answer(
					route.request().url().includes("streamline=month")
						? [purchase(7)]
						: []
				)
			)
		);
		await page.route(/\/api\/v1\/transactions\/mark-fail/, route => {
			code = 300;
			return route.fulfill({ json: { msg: "Transactions updated" } });
		});
		await waitForCallAllowance(page, (await apiSignIn(request, AGENT)).token);
		await login(page, AGENT);
		await open(page, "/transactions");

		const table = page.getByRole("region", { name: "Transactions" });
		await expect(table.getByText("pending")).toHaveCount(2);
		for (const row of await page
			.getByRole("checkbox", { name: /^Select transaction/ })
			.all())
			await row.check();
		await page.getByRole("button", { name: "fail selected" }).click();
		await expect(table.getByText("failed")).toHaveCount(2);
		await expect(table.getByText("pending")).toHaveCount(0);
		await page
			.getByRole("dialog")
			.getByRole("button", { name: "close", exact: true })
			.click();

		await page.getByRole("button", { name: "my transactions" }).click();
		await page
			.getByRole("button", { name: /(?<!today)'s transactions/i })
			.click();
		await expect(table.getByText("T7")).toBeVisible();
	});

	test("show the money each payment provider brought in (ISS-0084)", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		await waitForCallAllowance(page, (await apiSignIn(request, AGENT)).token);
		await login(page, AGENT);
		await open(page, "/wallets/provider");
		await page.getByRole("button", { name: "monthly" }).click();
		await expect(page.getByText("Flutterwave")).toBeVisible();
		await expect(page.getByText("BudPay")).toBeVisible();
		await expect(page.getByText(/^January, \d{4}$/)).toBeVisible();
		expect(await accessibilityFaults(page)).toEqual([]);

		// a busy month's figures are readable on a tablet and a phone: no cell is cut off, the table scrolls instead
		const busy: Record<string, number> = { month: 1 };
		for (const name of ["monnify", "flutter", "paystack", "budpay", "manual"])
			Object.assign(busy, {
				[`${name}Total`]: 12400300,
				[`${name}Count`]: 310,
			});
		await page.route(/manage-wallet-provider/, route =>
			route.fulfill({
				json: { data: { daily: [], weekly: [], monthly: [busy] } },
			})
		);
		for (const width of [820, 390]) {
			await page.setViewportSize({ width, height: 800 });
			await open(page, "/wallets/provider");
			await page.getByRole("button", { name: "monthly" }).click();
			const table = page.getByRole("region", {
				name: "Money by payment provider",
			});
			await expect(table.getByText("12,400,300.00").first()).toBeVisible();
			const cut = await table.evaluate(el =>
				[...el.querySelectorAll(".col")]
					.filter(
						cell =>
							cell.scrollWidth > cell.clientWidth + 1 ||
							cell.scrollHeight > cell.clientHeight + 1
					)
					.map(cell => cell.textContent)
			);
			expect(cut, `cut off at ${width}px`).toEqual([]);
			expect(await accessibilityFaults(page)).toEqual([]);
		}
	});

	test("have a menu the keyboard can open on a phone, and a calendar that fits a tablet (ISS-0079)", async ({
		page,
		request,
	}) => {
		test.setTimeout(180_000); // room for the wait below
		await waitForCallAllowance(page, (await apiSignIn(request, AGENT)).token);
		await login(page, AGENT);

		for (const width of [1366, 1024, 800]) {
			await page.setViewportSize({ width, height: 768 });
			const beyond = await page.locator(".react-calendar").evaluate(el => {
				const { right } = el.getBoundingClientRect();
				return [...el.querySelectorAll("abbr")]
					.filter(day => day.getBoundingClientRect().right > right)
					.map(day => day.textContent);
			});
			expect(beyond, `${width} px`).toEqual([]);
		}

		await page.setViewportSize({ width: 390, height: 844 });
		const link = page.getByRole("link", { name: "Refer a friend" });
		await expect(link).toBeHidden();
		const menu = page.getByRole("button", { name: "Open or close the menu" });
		await menu.focus();
		await page.keyboard.press("Enter");
		await expect(link).toBeVisible();
		// and one can see where the keyboard is
		expect(await menu.evaluate(el => getComputedStyle(el).outlineStyle)).toBe(
			"solid"
		);
		expect(await accessibilityFaults(page)).toEqual([]);
	});
});

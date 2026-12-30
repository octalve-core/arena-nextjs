import { expect, test } from "@playwright/test";
import { accessibilityFaults } from "./accessibility";

/**
 * Browser walkthrough that needs no database: the server-rendered landing page,
 * the client-rendered public pages, and the API's contract at the HTTP edge.
 * Flows that need data live in e2e/authenticated.spec.ts (requires E2E_DATABASE_URL).
 */

test.describe("landing page (server-rendered)", () => {
	test("is in the first HTML response, before any JavaScript runs", async ({
		request,
	}) => {
		const html = await (await request.get("/")).text();
		expect(html).toContain("<title>Cheap VTU Website in Nigeria");
		expect(html).toContain('name="description"');
		// Real landing content, not an empty shell
		expect(html).toMatch(/Log in/);
		expect(html).toMatch(/Get started/);
	});

	test("renders, drops the preloader and links into the app", async ({
		page,
		baseURL,
	}) => {
		const errors: string[] = [];
		page.on("pageerror", e => errors.push(e.message));
		// ISS-0088: a slow font server elsewhere must not hold the page up
		page.on("request", r => {
			if (
				["font", "stylesheet"].includes(r.resourceType()) &&
				!r.url().startsWith(String(baseURL))
			)
				errors.push(`asks another server for ${r.url()}`);
		});

		await page.goto("/");
		await expect(page.locator("#app-preloader")).toBeHidden({
			timeout: 10_000,
		});
		await expect(page.locator("body")).toContainText(/data|airtime/i);
		await expect
			.poll(() =>
				page.evaluate(() =>
					[...document.fonts].some(
						f =>
							f.family.replaceAll('"', "") === "Nunito" && f.status === "loaded"
					)
				)
			)
			.toBe(true);
		expect(errors, errors.join("\n")).toEqual([]);
		expect(await accessibilityFaults(page)).toEqual([]);
	});
});

test.describe("public pages (client-rendered)", () => {
	for (const path of [
		"/login",
		"/register",
		"/activate",
		"/forget-password",
		"/contact",
	]) {
		test(`${path} mounts the form`, async ({ page }) => {
			const errors: string[] = [];
			page.on("pageerror", e => errors.push(e.message));

			await page.goto(path);
			await expect(page.locator("#app-preloader")).toBeHidden({
				timeout: 15_000,
			});
			await expect(page.locator("input").first()).toBeVisible();
			expect(errors, errors.join("\n")).toEqual([]);
			expect(await accessibilityFaults(page)).toEqual([]);
		});
	}

	for (const [path, title] of [
		["/terms", "Terms and conditions"],
		["/privacy", "Privacy policy"],
	]) {
		test(`${path} can be read, from sign-up too (ISS-0087)`, async ({
			page,
		}) => {
			await page.goto("/register");
			const opened = page.waitForEvent("popup");
			await page
				.locator("label[for=accept-terms]")
				.getByRole("link", { name: title.toLowerCase() })
				.click();
			const legal = await opened;
			await expect(legal).toHaveURL(new RegExp(`${path}$`));
			await expect(legal.getByRole("heading", { name: title })).toBeVisible({
				timeout: 30_000,
			});
			expect(await accessibilityFaults(legal)).toEqual([]);
			// reading it did not tick the box
			await expect(page.locator("#accept-terms")).not.toBeChecked();
		});
	}

	test("a signed-out visitor on a members' page is asked to sign in (ISS-0074)", async ({
		page,
	}) => {
		for (const path of ["/dashboard", "/transactions", "/users/profile/abc"]) {
			await page.goto(path);
			await expect(page, path).toHaveURL(/\/login/, { timeout: 30_000 });
			await expect(page.locator('input[name="password"]')).toBeVisible();
			await expect(page.getByText("Oh No!")).toBeHidden();
		}
	});

	test("unknown page shows the 'Oh No!' error page", async ({ page }) => {
		await page.goto("/definitely-not-a-page");
		await expect(page.getByText("Oh No!")).toBeVisible({ timeout: 15_000 });
	});

	test("landing → login navigation works client-side", async ({ page }) => {
		await page.goto("/");
		await page.getByRole("link", { name: "Log in" }).click();
		await expect(page).toHaveURL(/\/login/);
		await page.goBack();
		await page.getByRole("link", { name: "Get started" }).first().click();
		await expect(page).toHaveURL(/\/register/);
	});
});

test.describe("API contract", () => {
	test("unknown route → 400 with the legacy error body", async ({
		request,
	}) => {
		const res = await request.get("/api/v1/nope");
		expect(res.status()).toBe(400);
		expect(await res.json()).toEqual({
			error: [{ msg: "Route not found", param: "server" }],
		});
	});

	test("CORS preflight is answered", async ({ request }) => {
		const res = await request.fetch("/api/v1/user/login", {
			method: "OPTIONS",
			headers: { "access-control-request-headers": "authorization" },
		});
		expect(res.status()).toBe(204);
		expect(res.headers()["access-control-allow-origin"]).toBe("*");
	});

	test("security headers are set on API responses", async ({ request }) => {
		const res = await request.get("/api/v1/nope");
		expect(res.headers()["x-content-type-options"]).toBe("nosniff");
	});
});

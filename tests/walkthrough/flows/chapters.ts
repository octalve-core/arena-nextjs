import { expect } from "@playwright/test";
import type { Walkthrough } from "../harness/fixture";

// Chapters of the walkthrough, one exported function each. journey.spec.ts runs them in order; scratch.spec.ts
// runs one at a time while it is being written. Like everything under flows/, they may only do what a person
// can do (see tests/unit/walkthrough-guard.test.ts).

/** The app answers most saves with a "Success" dialog; read what it says, then close it like a person. */
export async function closeSuccess(
	wt: Walkthrough,
	expected?: RegExp
): Promise<string> {
	const dialog = wt.page.getByRole("dialog").filter({ hasText: /success/i });
	await expect(dialog).toBeVisible();
	const text = await wt.read(dialog.locator("p").first());
	if (expected) expect(text).toMatch(expected);
	await wt.click(dialog.getByRole("button", { name: "close", exact: true }));
	await expect(dialog).toBeHidden();
	return text;
}

/** The agent decides what the site sells: picks plans from the provider's list and prices them. */
export async function agentProducts(wt: Walkthrough): Promise<void> {
	const { page } = wt;

	await wt.step(
		"Products: open the data product",
		"The agent opens Products, then Data",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "Products", exact: true }).first()
			);
			await wt.click(page.locator("a[href='/products/data']").first());
			await expect(
				page.getByRole("button", { name: "Main Data List" })
			).toBeVisible();
		}
	);

	await wt.step(
		"Products: the provider's data plans",
		"The agent looks at the plans the provider offers",
		async () => {
			await wt.click(page.getByRole("button", { name: "Main Data List" }));
			await expect(
				page.getByRole("heading", { name: "MTN", exact: true })
			).toBeVisible();
		}
	);

	const plans: [string, number, number, number, number][] = [
		["MTN", 1, 300, 280, 270],
		["GLO", 1, 310, 290, 280],
		["AIRTEL", 1, 320, 300, 290],
	];
	for (const [network, type, price, reseller, topuser] of plans)
		await wt.step(
			`Products: sell a ${network} data plan`,
			`Pricing a ${network} plan for customers`,
			async () => {
				await wt.click(page.getByRole("button", { name: "add new data" }));
				const dialog = page.getByRole("dialog");
				await expect(dialog).toBeVisible();
				await wt.choose(dialog.locator("select").nth(0), network);
				await wt.choose(dialog.locator("select").nth(1), { index: type });
				const prices = dialog.getByPlaceholder("500");
				await wt.type(prices.nth(1), String(price), { replace: true });
				await wt.type(prices.nth(2), String(reseller), { replace: true });
				await wt.type(prices.nth(3), String(topuser), { replace: true });
				await wt.click(
					dialog.getByRole("button", { name: "add", exact: true })
				);
				await closeSuccess(wt);
			}
		);

	await wt.step(
		"Products: the site's own data list",
		"The plans the agent added are now the site's price list",
		async () => {
			await wt.click(page.getByRole("button", { name: "data list" }));
			for (const [network] of plans)
				await expect(
					page.getByText(network, { exact: true }).first()
				).toBeVisible();
		}
	);
}

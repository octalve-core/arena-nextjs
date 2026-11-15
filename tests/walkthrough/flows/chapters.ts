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
			await wt.click(
				page.getByRole("button", { name: "data list", exact: true })
			);
			for (const [network] of plans)
				await expect(
					page.getByText(network, { exact: true }).first()
				).toBeVisible();
		}
	);
}

export const CUSTOMER_EMAIL = "tunde.bello@example.test";

/** The customer has no money yet: the agent tops the wallet up by hand, the way a shop would after a bank transfer. */
export async function agentFundsCustomer(wt: Walkthrough): Promise<void> {
	const { page } = wt;

	await wt.step(
		"Wallet: open manual top up",
		"The agent opens Wallet, then Manual top up",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "Wallet", exact: true }).first()
			);
			await wt.click(
				page.getByRole("link", { name: /manual top up/i }).first()
			);
			await expect(
				page.getByRole("button", { name: "manual top up" })
			).toBeVisible();
		}
	);

	await wt.step(
		"Wallet: top up the customer's wallet",
		"The agent credits N20,000 to the customer, found by e-mail",
		async () => {
			await wt.click(page.getByRole("button", { name: "manual top up" }));
			const dialog = page.getByRole("dialog");
			await expect(dialog).toBeVisible();
			await wt.choose(dialog.locator("select").first(), {
				label: "User Email",
			});
			await wt.type(
				dialog.getByPlaceholder("example@mail.com"),
				CUSTOMER_EMAIL
			);
			await wt.type(dialog.getByPlaceholder("2000"), "20000");
			await wt.click(
				dialog.getByRole("button", { name: "top up", exact: true })
			);
			await closeSuccess(wt);
		}
	);

	await wt.step(
		"Wallet: the top up is in the manual history",
		"The new entry shows in the manual funding history",
		async () => {
			await expect(page.getByText(/20,000/).first()).toBeVisible();
		}
	);
}

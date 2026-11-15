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

/** Opens one tile on the Products page and waits for that product's page. */
async function openProduct(
	wt: Walkthrough,
	tile: string,
	heading: RegExp
): Promise<void> {
	const { page } = wt;
	await wt.click(
		page.getByRole("link", { name: "Products", exact: true }).first()
	);
	await wt.click(page.getByRole("link", { name: tile, exact: true }).first());
	await expect(
		page.getByRole("heading", { name: heading, level: 1 })
	).toBeVisible();
}

/** The customer buys airtime: pick the network, amount and number, check the summary, pay. */
export async function userBuysAirtime(wt: Walkthrough): Promise<void> {
	const { page } = wt;

	await wt.step(
		"Airtime: open the airtime product",
		"The customer opens Products, then Airtime",
		async () => {
			await openProduct(wt, "Airtime", /airtime/i);
		}
	);

	await wt.step(
		"Airtime: buy N200 of MTN airtime",
		"The customer fills in the buy airtime form",
		async () => {
			await wt.click(page.getByRole("button", { name: "buy airtime" }));
			const dialog = page.getByRole("dialog");
			await expect(dialog).toBeVisible();
			await wt.choose(dialog.locator("select"), "MTN");
			await wt.type(dialog.getByPlaceholder("500"), "200");
			await wt.type(dialog.getByPlaceholder("08012345678"), "08031112222");
			await wt.click(dialog.getByRole("button", { name: "proceed" }));
			await expect(dialog).toContainText("Recipient number");
		}
	);

	await wt.step(
		"Airtime: check the summary and pay",
		"The summary shows what will be bought; the customer confirms",
		async () => {
			const dialog = page.getByRole("dialog");
			await expect(dialog).toContainText("08031112222");
			await wt.click(dialog.getByRole("button", { name: "buy", exact: true }));
			await closeSuccess(wt);
		}
	);

	await wt.step(
		"Airtime: the purchase is in the history",
		"The new airtime purchase shows in the customer's airtime history",
		async () => {
			await expect(page.getByText("08031112222").first()).toBeVisible();
		}
	);
}

/** The customer buys a data bundle the agent priced earlier (MTN SME 500MB at N300). */
export async function userBuysData(wt: Walkthrough): Promise<void> {
	const { page } = wt;

	await wt.step(
		"Data: open the data product",
		"The customer opens Products, then Data",
		async () => {
			await openProduct(wt, "Data", /data/i);
		}
	);

	await wt.step(
		"Data: pick a bundle for a phone number",
		"The customer chooses the network and bundle and enters a number",
		async () => {
			await wt.click(page.getByRole("button", { name: "buy data" }));
			const dialog = page.getByRole("dialog");
			await expect(dialog).toBeVisible();
			await wt.choose(dialog.locator("select").first(), { label: "MTN [SME]" });
			await wt.choose(dialog.locator("select").nth(1), { index: 1 });
			await expect(dialog.getByRole("spinbutton")).toHaveValue("300");
			await wt.type(dialog.getByRole("textbox"), "08031112222");
			await wt.click(dialog.getByRole("button", { name: "proceed" }));
			await expect(dialog).toContainText("Plan: 500MB");
		}
	);

	await wt.step(
		"Data: check the summary and pay",
		"The summary shows the bundle and price; the customer confirms",
		async () => {
			const dialog = page.getByRole("dialog");
			await expect(dialog).toContainText("08031112222");
			await wt.click(dialog.getByRole("button", { name: "buy", exact: true }));
			await closeSuccess(wt);
		}
	);

	await wt.step(
		"Data: the purchase is in the history",
		"The new data purchase shows in the customer's data history",
		async () => {
			await expect(page.getByText("08031112222").first()).toBeVisible();
		}
	);
}

/** The customer pays a cable (TV) subscription: the app checks the smart card first and shows the holder's name. */
export async function userBuysCable(wt: Walkthrough): Promise<void> {
	const { page } = wt;

	await wt.step(
		"Cable: open the cable subscriptions",
		"The customer opens Products, then Cable Subscriptions",
		async () => {
			await openProduct(wt, "Cable Subscriptions", /tv subscriptions/i);
		}
	);

	await wt.step(
		"Cable: choose a package and enter the smart card",
		"The customer picks the cable company and package and types the smart card number",
		async () => {
			await wt.click(page.getByRole("button", { name: "subscribe" }));
			const dialog = page.getByRole("dialog");
			await expect(dialog).toBeVisible();
			await wt.choose(dialog.locator("select").first(), { index: 1 });
			await wt.choose(dialog.locator("select").nth(1), { index: 1 });
			await wt.type(dialog.getByPlaceholder("08012345678"), "7012345678");
			await expect(
				dialog.getByRole("button", { name: "proceed" })
			).toBeEnabled();
			await wt.click(dialog.getByRole("button", { name: "proceed" }));
			await expect(dialog).toContainText("Customer name");
		}
	);

	await wt.step(
		"Cable: check the smart card holder and pay",
		"The summary shows who owns the smart card; the customer confirms",
		async () => {
			const dialog = page.getByRole("dialog");
			await expect(dialog).toContainText("ADA OBI");
			await wt.click(dialog.getByRole("button", { name: "pay", exact: true }));
			await closeSuccess(wt);
		}
	);

	await wt.step(
		"Cable: the subscription is in the history",
		"The new cable payment shows in the customer's cable history",
		async () => {
			await expect(page.getByText("7012345678").first()).toBeVisible();
		}
	);
}

/** The customer pays an electricity bill: the app validates the meter, shows the account holder, then pays. */
export async function userBuysElectricity(wt: Walkthrough): Promise<void> {
	const { page } = wt;

	await wt.step(
		"Electricity: open the electricity bills",
		"The customer opens Products, then Electricity Bills",
		async () => {
			await openProduct(wt, "Electricity bills", /electricity bills/i);
		}
	);

	await wt.step(
		"Electricity: fill in the meter and the amount",
		"The customer picks prepaid and the electricity company, then types the meter number and amount",
		async () => {
			await wt.click(page.getByRole("button", { name: "pay bills" }));
			const dialog = page.getByRole("dialog");
			await expect(dialog).toBeVisible();
			await wt.choose(dialog.locator("select").nth(0), "PREPAID");
			await wt.choose(dialog.locator("select").nth(1), { index: 1 });
			await wt.type(
				dialog.locator('input[type="number"]').first(),
				"45012345678"
			);
			await wt.type(dialog.getByPlaceholder("500"), "2000");
			await wt.type(dialog.getByPlaceholder("080 000 0000"), "08031112222");
			await expect(
				dialog.getByRole("button", { name: "proceed" })
			).toBeEnabled();
			await wt.click(dialog.getByRole("button", { name: "proceed" }));
			await expect(dialog).toContainText("Customer name");
		}
	);

	await wt.step(
		"Electricity: check the account holder and pay",
		"The summary shows the meter's owner and address; the customer confirms",
		async () => {
			const dialog = page.getByRole("dialog");
			await expect(dialog).toContainText("ADA OBI");
			await wt.click(dialog.getByRole("button", { name: "pay", exact: true }));
			await closeSuccess(wt);
		}
	);

	await wt.step(
		"Electricity: the payment is in the history",
		"The new bill payment shows in the customer's bills history",
		async () => {
			await expect(page.getByText("45012345678").first()).toBeVisible();
		}
	);
}

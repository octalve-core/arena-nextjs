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

/** The app answers a refused action with an "Error" dialog; read it, close it. */
export async function closeError(
	wt: Walkthrough,
	expected: RegExp
): Promise<string> {
	const dialog = wt.page
		.getByRole("dialog")
		.filter({ hasText: expected })
		.last();
	await expect(dialog).toBeVisible();
	const text = await wt.read(dialog);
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

const CUSTOMER_NAME = "Bello Tunde"; // the Users list shows "<last name> <first name>"

/** The agent looks after the customer from the Users page: bonus, message, privilege, suspend and activate. */
export async function agentManagesUsers(wt: Walkthrough): Promise<void> {
	const { page } = wt;
	const manage = page.getByRole("button", {
		name: `Manage ${CUSTOMER_NAME}`,
	});
	const top = () => page.getByRole("dialog").last();

	await wt.step(
		"Users: find the customer",
		"The agent opens Users and sees the new customer with the balance the purchases left",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "Users", exact: true }).first()
			);
			await expect(page.getByText(CUSTOMER_NAME).first()).toBeVisible();
			// N20,000 funded - N200 + N300 + N2,950 + N2,000 purchases (airtime, data, cable, electricity) - 2 x N100 left
			// pending by the provider (the four refused ones were refunded) = N14,350
			await expect(page.getByText("14,350.00").first()).toBeVisible();
		}
	);

	await wt.step(
		"Users: give the customer a bonus",
		"The agent opens Manage User and sends a N500 welcome bonus",
		async () => {
			await wt.click(manage);
			await wt.click(top().getByRole("button", { name: "give bonus" }));
			const bonus = top();
			await wt.type(bonus.getByPlaceholder("Enter title"), "Welcome bonus");
			await wt.type(
				bonus.getByPlaceholder("Enter description"),
				"Thanks for joining Data Arena"
			);
			await wt.type(bonus.getByPlaceholder("5000"), "500");
			await wt.click(bonus.getByRole("button", { name: "send", exact: true }));
			await closeSuccess(wt);
		}
	);

	await wt.step(
		"Users: send the customer a message",
		"From the same Manage User window the agent writes the customer a notification",
		async () => {
			await wt.click(top().getByRole("button", { name: "notification" }));
			const note = top();
			await wt.type(
				note.locator("textarea"),
				"Your account is ready. Fund your wallet to start buying."
			);
			await wt.click(note.getByRole("button", { name: "send", exact: true }));
			await closeSuccess(wt);
		}
	);

	for (const [from, to, label] of [
		["user", "Reseller", "reseller"],
		["reseller", "User", "customer"],
	])
		await wt.step(
			`Users: switch the customer to ${label}`,
			`The agent changes the customer's privilege from ${from} to ${label}`,
			async () => {
				await wt.click(
					top().getByRole("button", { name: `switch privilege ${from}` })
				);
				const dialog = top();
				await wt.click(dialog.getByText(to, { exact: true }));
				await wt.click(dialog.getByRole("button", { name: "yes" }));
				await closeSuccess(wt);
				await wt.click(manage);
			}
		);

	for (const [button, word] of [
		["Disable user", "Suspend"],
		["Activate user", "Activate"],
	])
		await wt.step(
			`Users: ${button.toLowerCase()}`,
			`The agent chooses "${button}" and confirms`,
			async () => {
				await wt.click(top().getByRole("button", { name: button }));
				const dialog = top();
				await expect(dialog).toContainText(`Do you want to ${word}`);
				await wt.click(dialog.getByRole("button", { name: "yes" }));
				await closeSuccess(wt);
				await wt.click(manage);
			}
		);
	for (const [button, where] of [
		["Profile", /\/users\/profile\//],
		["wallet history", /\/users\/wallet\//],
		["purchase history", /\/users\/purchase\//],
	] as [string, RegExp][]) {
		// the page ends its own step, so it is screenshotted, scanned and ticked in the coverage matrix
		await wt.step(
			`Users: the customer's ${button.toLowerCase()}`,
			`From Manage User the agent opens the customer's ${button.toLowerCase()}`,
			async () => {
				await wt.click(top().getByRole("button", { name: button }));
				await expect(page).toHaveURL(where);
				await expect(page.locator("main")).toContainText(/tunde|bello/i);
			}
		);
		await wt.step(
			`Users: back from the customer's ${button.toLowerCase()}`,
			"The agent goes back to the list of users and opens Manage User again",
			async () => {
				await wt.back();
				await expect(page).toHaveURL(/\/users$/);
				await wt.click(manage);
			}
		);
	}

	await wt.step(
		"Users: close Manage User",
		"The agent is done with this customer and closes the Manage User window",
		async () => {
			await wt.click(top().getByRole("button", { name: "Go back" }));
			await expect(page.getByRole("dialog")).toBeHidden();
		}
	);
}

/**
 * Six more airtime purchases whose outcome the provider decides by the number (see the mock provider): two it
 * leaves pending, two it refuses, two it refuses with "retry later". They give the agent something to deal with.
 */
export async function userBuysTroubledAirtime(wt: Walkthrough): Promise<void> {
	const { page } = wt;
	const buys: [phone: string, label: string, answer: RegExp | null][] = [
		["08000000400", "the provider leaves pending", null],
		["08000000402", "the provider also leaves pending", null],
		["08000000300", "the provider refuses", /purchase refused/i],
		["08000000302", "the provider refuses again", /purchase refused/i],
		["08000000401", "the provider says to retry later", /retry later/i],
		["08000000403", "the provider again says to retry later", /retry later/i],
	];
	await wt.step(
		"Airtime: back to the airtime product",
		"The customer opens Products, then Airtime, to buy a few more times",
		async () => {
			await openProduct(wt, "Airtime", /airtime/i);
		}
	);
	for (const [phone, label, refusal] of buys)
		await wt.step(
			`Airtime: N100 to ${phone}, ${label}`,
			`The customer buys N100 of MTN airtime for ${phone}; ${label}`,
			async () => {
				await wt.click(page.getByRole("button", { name: "buy airtime" }));
				const dialog = page.getByRole("dialog");
				await expect(dialog).toBeVisible();
				await wt.choose(dialog.locator("select"), "MTN");
				await wt.type(dialog.getByPlaceholder("500"), "100");
				await wt.type(dialog.getByPlaceholder("08012345678"), phone);
				await wt.click(dialog.getByRole("button", { name: "proceed" }));
				await expect(dialog).toContainText("Recipient number");
				await wt.click(
					dialog.getByRole("button", { name: "buy", exact: true })
				);
				if (refusal) {
					await closeError(wt, refusal);
					// the summary stays open after a refusal: close it like a person
					await wt.click(
						page
							.getByRole("dialog")
							.last()
							.getByRole("button", { name: "Go back" })
					);
				} else await closeSuccess(wt);
				await expect(page.getByRole("dialog")).toBeHidden();
			}
		);
}

/** The agent records a purchase by hand for the customer (Manage User > add transaction). */
export async function agentAddsTransactions(wt: Walkthrough): Promise<void> {
	const { page } = wt;
	const manage = page.getByRole("button", { name: `Manage ${CUSTOMER_NAME}` });
	const form = () => page.getByRole("dialog").last();

	await wt.step(
		"Add transaction: open it for the customer",
		"From Manage User the agent chooses add transaction; the customer is already picked",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "Users", exact: true }).first()
			);
			await wt.click(manage);
			await wt.click(
				page
					.getByRole("dialog")
					.last()
					.getByRole("button", { name: "add transaction" })
			);
			await expect(page).toHaveURL(/\/transactions\/add/);
			await expect(
				page
					.getByRole("heading", { name: /add transaction/i, level: 3 })
					.first()
			).toBeVisible();
		}
	);

	await wt.step(
		"Add transaction: airtime",
		"The agent records N150 of MTN airtime that was sold outside the app",
		async () => {
			await wt.click(
				page.getByRole("button", { name: "airtime", exact: true })
			);
			await expect(form()).toContainText(/add airtime/i);
			await wt.choose(form().locator("select").nth(1), "MTN");
			await wt.type(form().getByPlaceholder("500"), "150");
			await wt.type(
				form().getByPlaceholder("08012345678").first(),
				"08031113333"
			);
			await wt.type(form().getByLabel("Provider reference"), "HW-AIR-0001");
			await wt.click(form().getByRole("button", { name: "proceed" }));
			await closeSuccess(wt, /airtime purchase/i);
		}
	);

	await wt.step(
		"Add transaction: data",
		"The agent records an MTN data bundle, priced from the agent's own plan",
		async () => {
			await wt.click(page.getByRole("button", { name: "data", exact: true }));
			await expect(form()).toContainText(/add data/i);
			await wt.choose(form().locator("select").nth(1), "MTN");
			await wt.choose(form().locator("select").nth(2), { index: 1 });
			await wt.type(form().getByPlaceholder("300").last(), "08031114444");
			await wt.type(form().getByLabel("Provider reference"), "HW-DATA-0001");
			await wt.click(form().getByRole("button", { name: "proceed" }));
			await closeSuccess(wt, /data purchase/i);
		}
	);
}

/** The agent deals with what is stuck: pending purchases and refused ones, one at a time and in bulk. */
export async function agentManagesTransactions(wt: Walkthrough): Promise<void> {
	const { page } = wt;
	const row = (phone: string) =>
		page.locator("div.row.bland2", { hasText: phone }).first();
	const open = async (phone: string) => {
		await wt.click(row(phone).getByText(phone).first());
		await expect(page.getByRole("dialog")).toContainText(
			/transaction details/i
		);
	};

	await wt.step(
		"Transactions: find what is stuck",
		"The agent opens Transactions and finds the customer's purchases, including the pending and refused ones",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "Transactions", exact: true }).first()
			);
			// the list shows ten rows to a page and the oldest of these purchases is on the second page
			await wt.choose(
				page.getByRole("combobox", { name: "Rows per page" }),
				"50"
			);
			await expect(page.getByText("08000000400").first()).toBeVisible();
			await expect(page.getByText("08000000300").first()).toBeVisible();
		}
	);

	const single: [phone: string, button: string, what: string][] = [
		[
			"08000000400",
			"fail transaction",
			"marks the pending purchase failed, which gives the money back",
		],
		[
			"08000000402",
			"validate transaction",
			"confirms the other pending purchase as delivered",
		],
		[
			"08000000300",
			"delete transaction",
			"deletes a purchase the provider refused",
		],
	];
	for (const [phone, button, what] of single)
		await wt.step(
			`Transactions: ${button} for ${phone}`,
			`The agent opens the purchase for ${phone} and ${what}`,
			async () => {
				await open(phone);
				await wt.click(
					page.getByRole("dialog").getByRole("button", { name: button })
				);
				await closeSuccess(wt);
			}
		);

	const bulk: [phone: string, button: string, what: string][] = [
		["08000000302", "delete selected", "deletes it"],
		["08000000401", "fail selected", "marks it failed"],
		["08000000403", "validate selected", "confirms it as delivered"],
	];
	for (const [phone, button, what] of bulk)
		await wt.step(
			`Transactions: ${button} for ${phone}`,
			`The agent ticks the refused purchase for ${phone} and, with the bulk button, ${what}`,
			async () => {
				await wt.click(row(phone).getByRole("checkbox"));
				await wt.click(page.getByRole("button", { name: button }));
				await closeSuccess(wt);
			}
		);
}

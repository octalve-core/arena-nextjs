import { test, expect } from "./harness/fixture";
import { readMail } from "./flows/inbox";
import { crawl } from "./flows/crawl";
import coverage from "./coverage.json";

const pagesFor = (role: string) =>
	coverage.items
		.filter(i => i.kind === "page" && i.role === role)
		.map(i => i.route);

const OWNER = {
	firstName: "Ada",
	lastName: "Owner",
	email: "ada.owner@example.test",
	telephone: "08031234567",
};
const SETUP_TOKEN = "walkthrough-setup-token-2026";

test("Data Arena: full walkthrough", async ({ wt }) => {
	const { page } = wt;
	let agentPassword = "";

	// ---------------------------------------------------------------------------------------------------------
	wt.as("guest");
	await wt.step(
		"Welcome: the public landing page",
		"A visitor opens the site for the first time",
		async () => {
			await wt.open("/");
			await expect(page.locator("body")).toContainText(/data|airtime|bills/i);
		}
	);

	await wt.step(
		"Setup: find the first-run wizard",
		"Nobody has set this site up yet: the login page says so",
		async () => {
			// The landing page has no "Log in" link. Its two "Get Started" buttons differ: the header one goes to
			// /register, the hero one to /login (recorded as a finding).
			await wt.click(page.getByRole("button", { name: "Get Started" }).nth(1));
			await expect(page).toHaveURL(/\/login/);
			await expect(page.getByText("First time here?")).toBeVisible();
			await wt.click(page.getByRole("link", { name: /set up this site/i }));
			await expect(
				page.getByRole("heading", { name: /set up your site/i })
			).toBeVisible();
		}
	);

	await wt.step(
		"Setup: wrong token is refused",
		"A wrong setup token is rejected",
		async () => {
			wt.expectFailure(
				/\/api\/v1\/setup/,
				"a wrong token is rejected on purpose"
			);
			await wt.type(
				page.getByLabel("First name", { exact: true }),
				OWNER.firstName
			);
			await wt.type(
				page.getByLabel("Last name", { exact: true }),
				OWNER.lastName
			);
			await wt.type(page.getByLabel("Email", { exact: true }), OWNER.email);
			await wt.type(
				page.getByLabel("Telephone", { exact: true }),
				OWNER.telephone
			);
			await wt.type(
				page.getByLabel("Setup token", { exact: true }),
				"not-the-token-value"
			);
			await wt.click(
				page.getByRole("button", { name: /create agent account/i })
			);
			await expect(page.getByText(/setup token is wrong/i)).toBeVisible();
		}
	);

	await wt.step(
		"Setup: create the first agent",
		"The owner enters the real setup token and creates the first agent",
		async () => {
			await wt.type(
				page.getByLabel("Setup token", { exact: true }),
				SETUP_TOKEN,
				{
					replace: true,
				}
			);
			await wt.click(
				page.getByRole("button", { name: /create agent account/i })
			);
			await expect(page.getByText(/activation pin/i).first()).toBeVisible();
		}
	);

	await wt.step(
		"Activate: read the PIN in the dev inbox",
		"The activation PIN arrives by e-mail (dev inbox)",
		async () => {
			const mail = await readMail(wt, {
				to: OWNER.email,
				subject: "Account Verification",
			});
			expect(mail.code).toMatch(/^\d{5}$/);
			await wt.click(page.getByRole("link", { name: /enter activation pin/i }));
			await expect(page).toHaveURL(/\/activate/);
			await wt.click(page.getByRole("textbox", { name: /Character 1/ }));
			await wt.typeHere(mail.code!);
			await wt.click(page.getByRole("button", { name: /confirm otp/i }));
			await expect(page).toHaveURL(/\/login/);
		}
	);

	await wt.step(
		"Login: the generated password arrives by e-mail",
		"Login details are e-mailed after activation",
		async () => {
			const mail = await readMail(wt, {
				to: OWNER.email,
				subject: "Your login details",
			});
			agentPassword = mail.text.match(/(@Pass\d+)/)![1];
		}
	);

	wt.as("agent");
	await wt.step(
		"Login: the agent signs in",
		"The owner signs in with the e-mailed password",
		async () => {
			await wt.type(page.locator('input[name="email"]'), OWNER.email);
			await wt.type(page.locator('input[name="password"]'), agentPassword);
			await wt.click(page.getByRole("button", { name: /sign in/i }));
			await expect(page).toHaveURL(/\/dashboard/);
		}
	);

	// ---------------------------------------------------------------------------------------------------------
	for (const nav of [
		"Dashboard",
		"Users",
		"Transactions",
		"Products",
		"Converter",
		"Notification",
		"Wallet",
		"Faqs",
		"Api Documentation",
	]) {
		await wt.step(
			`Agent menu: ${nav}`,
			`Opening ${nav} from the menu`,
			async () => {
				await wt.click(
					page.getByRole("link", { name: nav, exact: true }).first()
				);
				wt.tickNav(nav);
			}
		);
	}
	await crawl(wt, {
		start: ["/dashboard"],
		targets: pagesFor("agent"),
		avoid: /logout/,
	});
});

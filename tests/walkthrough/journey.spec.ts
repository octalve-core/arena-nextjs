import { test, expect } from "./harness/fixture";
import { readMail } from "./flows/inbox";
import { crawl, reportUnreached } from "./flows/crawl";
import { menuTour, resetPassword, signIn, signOut } from "./flows/auth";
import { agentRunsTheStaff, guestReadsLegalPages } from "./flows/staff";
import {
	agentProducts,
	agentFundsCustomer,
	agentManagesUsers,
	agentAnswersUpgrades,
	agentAnswersConversions,
	agentAnswersPendingTransfers,
	agentApiKey,
	agentConverterNumbers,
	agentDirectDebit,
	agentEducationPlans,
	agentEditsAndRemovesUser,
	agentEditsPlans,
	agentFaqs,
	agentFindsTransactions,
	agentManualBank,
	agentSeesProviderFunding,
	agentSeesReferrals,
	agentSetsAutoFund,
	agentSettings,
	clearDevInbox,
	registerExtraCustomer,
	userRequestsConversions,
	userSeesConversionAnswers,
	userSendsHeldTransfers,
	beInformed,
	userAsksForUpgrades,
	userBuysEducation,
	userChangesAvatar,
	userChangesPassword,
	userMovesEarnings,
	userNotifications,
	userSettings,
	userTransfersWithPin,
	agentAddsTransactions,
	agentManagesTransactions,
	userBuysAirtime,
	userBuysTroubledAirtime,
	userBuysData,
	userBuysCable,
	userBuysElectricity,
} from "./flows/chapters";
import coverage from "./coverage.json";

const pagesFor = (role: string) =>
	coverage.items
		.filter(i => i.kind === "page" && i.role === role && !(i as any).reason)
		.map(i => i.route);
const menuFor = (role: string) =>
	coverage.items
		.filter(i => i.kind === "nav" && i.role === role && !(i as any).reason)
		.map(i => i.feature.replace(/^Nav: /, ""));

const OWNER = {
	firstName: "Ada",
	lastName: "Owner",
	email: "ada.owner@example.test",
	telephone: "08031234567",
};
const SETUP_TOKEN = "walkthrough-setup-token-2026";
const SITE_MAILBOX = "contact@dataarena.example.test";

const USER = {
	firstName: "Tunde",
	lastName: "Bello",
	email: "tunde.bello@example.test",
	telephone: "08098765432",
	dateOfBirth: "12-Jan-1995",
	bvn: "22334455667",
	password: "Passw0rd!2026",
	newPassword: "Fresh#Pass2027",
	finalPassword: "Third#Pass2028",
};

test("Data Arena: full walkthrough", async ({ wt }) => {
	const { page } = wt;
	let agentPassword = "";

	// =========================================================================================================
	// 1. A visitor, an empty site
	// =========================================================================================================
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
		"Contact: send a message to the site",
		"The visitor writes to the site owner through the contact form",
		async () => {
			await wt.click(page.getByRole("link", { name: "Contact Us" }));
			await expect(page).toHaveURL(/\/contact/);
			await wt.type(page.getByPlaceholder("Name"), "Chika Visitor");
			await wt.type(
				page.getByPlaceholder("Email"),
				"chika.visitor@example.test"
			);
			await wt.type(
				page.getByPlaceholder("Message"),
				"Hello, do you sell MTN data bundles?"
			);
			await wt.click(page.getByRole("button", { name: "Send" }));
			await expect(
				page.getByText(/thank you for contacting us/i)
			).toBeVisible();
		}
	);

	await wt.step(
		"Contact: the message arrives in the site's mailbox",
		"The site's mailbox (dev inbox) received it",
		async () => {
			const mail = await readMail(wt, {
				to: SITE_MAILBOX,
				subject: "Mail from Chika Visitor",
			});
			expect(mail.text).toContain("do you sell MTN data bundles");
			await wt.click(page.getByRole("link", { name: "Data Arena home" }));
			await expect(page).toHaveURL(/\/$/);
		}
	);

	await wt.step(
		"Setup: find the first-run wizard",
		"Nobody has set this site up yet: the login page says so",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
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
				{ replace: true }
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
			await signIn(wt, OWNER.email, agentPassword);
		}
	);

	// =========================================================================================================
	// 2. The agent's side
	// =========================================================================================================
	await menuTour(wt, menuFor("agent"));
	await agentProducts(wt);

	await wt.step(
		"Sign out: the agent leaves",
		"The agent logs out from the menu",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 3. A new customer
	// =========================================================================================================
	wt.as("guest");
	await wt.step(
		"Register: find the sign-up form",
		"A new customer opens the login page and chooses Create Account",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await expect(page.getByText("First time here?")).toBeHidden(); // an agent exists now: no setup link
			await wt.click(page.getByRole("link", { name: "Create Account" }));
			await expect(page).toHaveURL(/\/register/);
		}
	);

	await wt.step(
		"Register: create the customer account",
		"Filling in the registration form",
		async () => {
			await wt.type(page.locator('input[name="firstName"]'), USER.firstName);
			await wt.type(page.locator('input[name="lastName"]'), USER.lastName);
			await wt.type(page.locator('input[name="email"]'), USER.email);
			await wt.type(page.locator('input[name="telephone"]'), USER.telephone);
			await wt.type(
				page.locator('input[name="dateOfBirth"]'),
				USER.dateOfBirth
			);
			await wt.type(page.locator('input[name="bvn"]'), USER.bvn);
			await wt.type(page.locator('input[name="password"]'), USER.password);
			await wt.type(
				page.locator('input[name="confirmPassword"]'),
				USER.password
			);
			await wt.click(page.locator('input[name="terms"]'));
			await wt.click(page.getByRole("button", { name: /sign up/i }));
			await expect(page).toHaveURL(/\/activate/);
		}
	);

	await wt.step(
		"Activate: the customer's own mailbox",
		"The customer's PIN is in the customer's mailbox, not the owner's",
		async () => {
			const mail = await readMail(wt, {
				to: USER.email,
				subject: "Account Verification",
			});
			expect(mail.code).toMatch(/^\d{5}$/);
			await wt.click(page.getByRole("textbox", { name: /Character 1/ }));
			await wt.typeHere(mail.code!);
			await wt.click(page.getByRole("button", { name: /confirm otp/i }));
			await expect(page).toHaveURL(/\/login/);
		}
	);

	await wt.step(
		"Login: a wrong password is refused",
		"A wrong password is rejected with a message",
		async () => {
			wt.expectFailure(
				/\/api\/v1\/user\/login/,
				"a wrong password is rejected on purpose"
			);
			await wt.type(page.locator('input[name="email"]'), USER.email);
			await wt.type(page.locator('input[name="password"]'), "wrong-Pass-1!");
			await wt.click(page.getByRole("button", { name: /sign in/i }));
			await expect(page).toHaveURL(/\/login/);
			const dialog = page.getByRole("dialog");
			await expect(dialog).toContainText(/invalid password/i);
			await wt.click(
				dialog.getByRole("button", { name: "close", exact: true })
			);
			await expect(dialog).toBeHidden();
		}
	);

	await resetPassword(wt, USER.email, USER.newPassword);

	wt.as("user");
	await wt.step(
		"Login: the customer signs in with the new password",
		"Signing in with the new password",
		async () => {
			await signIn(wt, USER.email, USER.newPassword);
		}
	);

	// =========================================================================================================
	// 4. The customer's side
	// =========================================================================================================
	await menuTour(wt, menuFor("user"));
	{
		const targets = pagesFor("user");
		const visited = new Set<string>();
		for (const entry of menuFor("user"))
			await crawl(wt, { from: entry, targets, avoid: /logout/, visited });
		reportUnreached(wt, targets, visited);
	}

	await wt.step(
		"Sign out: the customer leaves",
		"The customer logs out from the menu",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 5. The agent again, now with a customer to look after
	// =========================================================================================================
	wt.as("agent");
	await wt.step(
		"Login: the agent comes back",
		"The owner signs in again to look after the new customer",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await signIn(wt, OWNER.email, agentPassword);
		}
	);
	const agentPages = pagesFor("agent");
	const agentVisited = new Set<string>();
	for (const entry of menuFor("agent"))
		await crawl(wt, {
			from: entry,
			targets: agentPages,
			avoid: /logout/,
			visited: agentVisited,
		});
	await agentFundsCustomer(wt);
	await wt.step(
		"Sign out: the agent leaves again",
		"The agent logs out",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 6. The customer comes back with money in the wallet
	// =========================================================================================================
	wt.as("user");
	await wt.step(
		"Login: the customer comes back",
		"The customer signs in again, now that the agent has topped up the wallet",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await signIn(wt, USER.email, USER.newPassword);
		}
	);
	await userBuysAirtime(wt);
	await userBuysTroubledAirtime(wt);
	await userBuysData(wt);
	await userBuysCable(wt);
	await userBuysElectricity(wt);
	await wt.step(
		"Sign out: the customer leaves again",
		"The customer logs out",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 7. The agent looks after the customer who has been buying
	// =========================================================================================================
	wt.as("agent");
	await wt.step(
		"Login: the agent comes back to the customer",
		"The owner signs in again to see what the customer did and to look after the account",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await signIn(wt, OWNER.email, agentPassword);
		}
	);
	await agentManagesUsers(wt);
	await agentAddsTransactions(wt);
	await agentManagesTransactions(wt);
	await agentConverterNumbers(wt);
	await agentEducationPlans(wt);
	await wt.step(
		"Sign out: the agent leaves after looking after the customer",
		"The agent logs out",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 8. The customer looks after the account: earnings, settings, a transfer, upgrade requests, notifications
	// =========================================================================================================
	wt.as("user");
	await wt.step(
		"Login: the customer returns to look after the account",
		"The customer signs in to move earnings, set a PIN and ask for an upgrade",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await signIn(wt, USER.email, USER.newPassword);
		}
	);
	await userMovesEarnings(wt);
	await userSettings(wt);
	await userChangesAvatar(wt);
	await userTransfersWithPin(wt);
	await userAsksForUpgrades(wt);
	await userRequestsConversions(wt);
	await userBuysEducation(wt);
	await userNotifications(wt);
	await userChangesPassword(wt, USER.newPassword, USER.finalPassword);
	await wt.step(
		"Sign out: the customer leaves with requests waiting",
		"The customer logs out",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 9. Someone else signs up; the agent answers the requests and holds wallet transfers for approval
	// =========================================================================================================
	wt.as("guest");
	await registerExtraCustomer(wt);
	wt.as("agent");
	await wt.step(
		"Login: the agent comes back to requests",
		"The owner signs in; the customer's requests are waiting",
		async () => {
			// the sign-up left the visitor on the login page already
			if (!/\/login/.test(page.url()))
				await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await signIn(wt, OWNER.email, agentPassword);
		}
	);
	await agentAnswersUpgrades(wt);
	await agentAnswersConversions(wt);
	await agentSetsAutoFund(wt, "Disabled");
	await wt.step(
		"Sign out: the agent leaves while transfers are held",
		"The agent logs out",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 10. The customer learns the outcome
	// =========================================================================================================
	wt.as("user");
	await wt.step(
		"Login: the customer signs in with the changed password",
		"The password changed in Settings is the one that works now",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await signIn(wt, USER.email, USER.finalPassword);
		}
	);
	await beInformed(
		wt,
		"the customer",
		/request to be a reseller has been approved/i
	);
	await wt.step(
		"Upgrade: the customer is now a reseller",
		"Settings shows the new privilege",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "Settings", exact: true }).first()
			);
			await expect(
				page.getByText("reseller", { exact: true }).first()
			).toBeVisible();
		}
	);
	await userSendsHeldTransfers(wt);
	await userSeesConversionAnswers(wt);
	await wt.step(
		"Sign out: the customer leaves for the last time",
		"The customer logs out",
		async () => {
			await signOut(wt);
		}
	);

	// =========================================================================================================
	// 11. The agent clears the held transfers and keeps the site: FAQs, API key, plans, funding, statistics
	// =========================================================================================================
	wt.as("agent");
	await wt.step(
		"Login: the agent comes back for the held transfers",
		"The owner signs in; two transfers wait for approval",
		async () => {
			await wt.click(page.getByRole("link", { name: "Log in" }));
			await expect(page).toHaveURL(/\/login/);
			await signIn(wt, OWNER.email, agentPassword);
		}
	);
	await agentAnswersPendingTransfers(wt);
	await agentSetsAutoFund(wt, "Enabled");
	await agentFaqs(wt);
	await agentApiKey(wt);
	await agentDirectDebit(wt);
	await agentSettings(wt);
	await agentEditsPlans(wt);
	await agentSeesProviderFunding(wt);
	await agentSeesReferrals(wt);
	await agentFindsTransactions(wt);
	await agentManualBank(wt);
	await agentRunsTheStaff(
		wt,
		{ email: OWNER.email, password: agentPassword },
		`${USER.lastName} ${USER.firstName}`
	);
	await agentEditsAndRemovesUser(wt);
	reportUnreached(wt, agentPages, agentVisited);
	await wt.step(
		"Sign out: the agent leaves for the last time",
		"The agent logs out",
		async () => {
			await signOut(wt);
		}
	);
	wt.as("guest");
	await guestReadsLegalPages(wt);
	await clearDevInbox(wt);
});

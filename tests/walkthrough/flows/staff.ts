import { expect } from "@playwright/test";
import type { Walkthrough } from "../harness/fixture";
import { signIn, signOut } from "./auth";
import { readMail } from "./inbox";

// The staff screens (ISS-0073) and the legal pages (ISS-0087), done as a person does them.

const EMPLOYEE = {
	firstName: "Ngozi",
	lastName: "Eze",
	email: "ngozi.eze@example.test",
	telephone: "08033334444",
};
const NAME = `${EMPLOYEE.lastName} ${EMPLOYEE.firstName}`;

/**
 * The owner takes on a customer support employee, who activates the account and looks a customer up; the owner then
 * changes the role and switches the account off. Starts and ends signed in as the owner.
 */
export async function agentRunsTheStaff(
	wt: Walkthrough,
	owner: { email: string; password: string },
	customerName: string
): Promise<void> {
	const { page } = wt;
	const menu = (name: string) =>
		wt.click(page.getByRole("link", { name, exact: true }).first());
	const row = () => page.getByRole("row").filter({ hasText: EMPLOYEE.email });
	const logIn = () =>
		wt.click(page.getByRole("link", { name: "Log in", exact: true }).first());
	let password = "";

	await wt.step(
		"Administration: who may do what",
		"The owner opens Administration and reads what each role may do, then the administrators",
		async () => {
			await menu("Administration");
			wt.tickNav("Administration");
			await expect(page.locator("main")).toContainText("Who may do what");
			await wt.pause(1500);
			await wt.click(page.getByRole("link", { name: "Manage admins" }));
			await expect(
				page.getByRole("region", { name: "Administrators" })
			).toContainText("(owner)");
		}
	);

	await wt.step(
		"Administration: add an employee",
		"The owner adds a customer support employee, who is e-mailed a code",
		async () => {
			await menu("Administration");
			await wt.click(page.getByRole("link", { name: "Manage employees" }));
			await wt.click(page.getByRole("button", { name: "add an employee" }));
			const dialog = page.getByRole("dialog", { name: "Add an employee" });
			await wt.type(dialog.getByLabel("First name"), EMPLOYEE.firstName);
			await wt.type(dialog.getByLabel("Last name"), EMPLOYEE.lastName);
			await wt.type(dialog.getByLabel("Email"), EMPLOYEE.email);
			await wt.type(dialog.getByLabel("Telephone number"), EMPLOYEE.telephone);
			await wt.choose(dialog.getByLabel("Role"), {
				label: "Customer support",
			});
			await wt.click(dialog.getByRole("button", { name: "create account" }));
			await expect(dialog).toBeHidden();
			await expect(row()).toContainText("Invited, not yet activated");
			await signOut(wt);
		}
	);

	wt.as("guest");
	await wt.step(
		"Employee: activate the account",
		"The new employee enters the code from the invitation and is e-mailed a password",
		async () => {
			const invitation = await readMail(wt, {
				to: EMPLOYEE.email,
				subject: "Activate your staff account",
			});
			expect(invitation.text).toContain("/activate");
			await logIn();
			await wt.click(page.getByRole("link", { name: "Activate account here" }));
			await wt.click(page.getByRole("textbox", { name: /Character 1/ }));
			await wt.typeHere(invitation.code!);
			await wt.click(page.getByRole("button", { name: /confirm otp/i }));
			await expect(page).toHaveURL(/\/login/);
			const details = await readMail(wt, {
				to: EMPLOYEE.email,
				subject: "Your login details",
			});
			password = details.text.match(/(@Pass\d+)/)![1];
		}
	);

	wt.as("agent");
	await wt.step(
		"Employee: customer support looks up a customer",
		"The employee sees the dashboard of their role and opens a customer's profile",
		async () => {
			await signIn(wt, EMPLOYEE.email, password);
			await expect(
				page.getByRole("heading", { name: "Customer support", exact: true })
			).toBeVisible();
			await wt.pause(1500);
			await wt.click(page.getByRole("link", { name: "Customers" }));
			await wt.click(
				page.getByRole("button", { name: `Manage ${customerName}` })
			);
			await wt.click(
				page.getByRole("dialog").last().getByRole("button", { name: "Profile" })
			);
			await expect(
				page.getByRole("button", { name: "reset password" })
			).toBeVisible();
			await wt.pause(1500);
			await signOut(wt);
		}
	);

	await wt.step(
		"Administration: change the role, then disable the account",
		"The owner signs in again, moves the employee to Finance and switches the account off",
		async () => {
			await logIn();
			await signIn(wt, owner.email, owner.password);
			await menu("Administration");
			await wt.click(page.getByRole("link", { name: "Manage employees" }));
			await wt.click(
				page.getByRole("button", { name: `Change role of ${NAME}` })
			);
			const change = page.getByRole("dialog", { name: "Change role" });
			await wt.choose(change.getByLabel("Role"), { label: "Finance" });
			await wt.click(change.getByRole("button", { name: "save role" }));
			await expect(change).toBeHidden();
			await expect(row()).toContainText("Finance");
			await wt.click(page.getByRole("button", { name: `Disable ${NAME}` }));
			const off = page.getByRole("dialog", { name: "Disable account" });
			await wt.click(off.getByRole("button", { name: "disable account" }));
			await expect(off).toBeHidden();
			await expect(row()).toContainText("Disabled");
		}
	);

	await wt.step(
		"Sales report: by day, month and year",
		"The owner reads what was sold and earned, and opens one sale",
		async () => {
			await menu("Sales report");
			wt.tickNav("Sales report");
			const totals = page.getByRole("list", { name: "Totals" });
			await expect(totals).toContainText("Amount sold");
			await wt.click(page.getByRole("button", { name: "Monthly report" }));
			await expect(totals).toContainText("Profit");
			await wt.pause(1500);
			await wt.click(page.getByRole("button", { name: "Yearly report" }));
			await wt.click(
				page.getByRole("button", { name: /^View details of/ }).first()
			);
			const sale = page.getByRole("dialog", { name: "Transaction details" });
			await wt.pause(1500);
			// the cross and the button under the receipt are both called Close: the button
			await wt.click(sale.getByRole("button", { name: "Close" }).last());
			await expect(sale).toBeHidden();
		}
	);

	await wt.step(
		"Wallet: funding approvals",
		"Funding and transfers that wait for a decision, on a page of their own",
		async () => {
			await menu("Wallet");
			await wt.click(page.getByRole("link", { name: "Funding approvals" }));
			await expect(page).toHaveURL(/\/wallets\/approvals/);
		}
	);
}

/** From the front page's footer to the terms, and from there to the privacy policy. */
export async function guestReadsLegalPages(wt: Walkthrough): Promise<void> {
	const { page } = wt;
	// one step each: a page counts as visited when a step ends on it
	await wt.step(
		"Legal: the terms",
		"A visitor opens the terms from the foot of the front page",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "Terms and conditions" }).last()
			);
			await expect(
				page.getByRole("heading", { name: "Terms and conditions" })
			).toBeVisible();
			await wt.pause(2000);
		}
	);
	await wt.step(
		"Legal: the privacy policy",
		"The terms lead on to the privacy policy",
		async () => {
			await wt.click(
				page.getByRole("link", { name: "privacy policy" }).first()
			);
			await expect(
				page.getByRole("heading", { name: "Privacy policy" })
			).toBeVisible();
			await wt.pause(2000);
		}
	);
}

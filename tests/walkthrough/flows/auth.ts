import { expect } from "@playwright/test";
import type { Role, Walkthrough } from "../harness/fixture";
import { readMail } from "./inbox";

/** Signs in on the /login page the way a person does. */
export async function signIn(
	wt: Walkthrough,
	email: string,
	password: string
): Promise<void> {
	const { page } = wt;
	await wt.type(page.locator('input[name="email"]'), email);
	await wt.type(page.locator('input[name="password"]'), password);
	await wt.click(page.getByRole("button", { name: /sign in/i }));
	await expect(page).toHaveURL(/\/dashboard/);
}

/** Logs out from the menu (the Logout entry asks "Do you want to logout?"). */
export async function signOut(wt: Walkthrough): Promise<void> {
	const { page } = wt;
	await wt.click(page.getByRole("link", { name: "Logout" }).first());
	await wt.click(page.getByRole("button", { name: "yes" }));
	await expect(page).toHaveURL(/\/$/);
}

/** Opens every entry of the signed-in role's menu, one click each. */
export async function menuTour(
	wt: Walkthrough,
	names: string[]
): Promise<void> {
	const { page } = wt;
	for (const name of names)
		await wt.step(
			`${wt.role === "agent" ? "Agent" : "User"} menu: ${name}`,
			`Opening ${name} from the menu`,
			async () => {
				await wt.click(page.getByRole("link", { name, exact: true }).first());
				wt.tickNav(name);
			}
		);
}

export type { Role };

/**
 * The forgot-password journey: ask for a code, read it in the mailbox, choose a new password. Starts on the
 * login page and ends there.
 */
export async function resetPassword(
	wt: Walkthrough,
	email: string,
	newPassword: string
): Promise<void> {
	const { page } = wt;

	await wt.step(
		"Forgot password: ask for a reset code",
		"The person forgot the password and asks for a reset",
		async () => {
			await wt.click(page.getByRole("link", { name: "Forgot Password?" }));
			await expect(page).toHaveURL(/\/forget-password/);
			await wt.type(page.locator('input[name="email"]'), email);
			await wt.click(page.getByRole("button", { name: "submit" }));
			await expect(
				page.getByRole("heading", { name: /verify your email/i })
			).toBeVisible();
		}
	);

	await wt.step(
		"Forgot password: enter the code from the mailbox",
		"The reset code is in the person's mailbox",
		async () => {
			const mail = await readMail(wt, { to: email, subject: "Password Reset" });
			const code = mail.text.match(/^(\d{4,6})$/m)![1];
			await wt.click(page.getByRole("textbox", { name: /Character 1/ }));
			await wt.typeHere(code);
			await wt.click(page.getByRole("button", { name: /confirm otp/i }));
			await expect(
				page.getByRole("heading", { name: /create password/i })
			).toBeVisible();
		}
	);

	await wt.step(
		"Forgot password: choose a new password",
		"Setting a new password",
		async () => {
			await wt.type(page.locator('input[name="password"]'), newPassword);
			await wt.type(page.locator('input[name="confirmpassword"]'), newPassword);
			await wt.click(page.getByRole("button", { name: "reset" }));
			await expect(page).toHaveURL(/\/login/);
		}
	);
}

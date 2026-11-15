import { expect } from "@playwright/test";
import type { Role, Walkthrough } from "../harness/fixture";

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

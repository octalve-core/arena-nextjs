import { expect } from "@playwright/test";
import type { Walkthrough } from "../harness/fixture";

/**
 * Reads a mail the way a person does: opens the DEV inbox (bottom-right), picks the mailbox and the message,
 * reads it off the screen, closes it again. Returns the text and any code shown.
 */
export async function readMail(
	wt: Walkthrough,
	opts: { to: string; subject: string }
): Promise<{ text: string; code: string | null }> {
	const { page } = wt;
	await wt.click(page.getByRole("button", { name: /dev email inbox/i }));
	const dialog = page.getByRole("dialog", { name: /dev email inbox/i });
	await expect(dialog).toBeVisible();

	// every address has its own mailbox: read the option that names this address, then pick it
	const mailbox = dialog.getByLabel("Mailbox");
	const label = (
		await mailbox.locator("option", { hasText: opts.to }).first().innerText()
	).trim();
	await wt.choose(mailbox, { label });

	await wt.click(
		dialog.getByRole("button", { name: new RegExp(opts.subject, "i") }).first()
	);
	const text = await wt.read(dialog.locator("pre"));
	const code = (await dialog.locator(".dei-code strong").count())
		? await wt.read(dialog.locator(".dei-code strong"))
		: null;
	await wt.pause(500); // long enough to read it in the recording
	await wt.click(
		dialog.getByRole("button", { name: /close dev email inbox/i })
	);
	return { text, code };
}

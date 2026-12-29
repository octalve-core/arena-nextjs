import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/**
 * Text that is still fading in has a paler colour than it ends up with, so let what is moving come to rest. A dialog is
 * see-through for a moment before it starts to fade in, and nothing moves then: wait for that too.
 */
export const settle = async (page: Page) => {
	await page
		.waitForFunction(
			() =>
				![...document.querySelectorAll(".modal.fade:not(.show)")].some(
					el => el.getClientRects().length > 0
				),
			undefined,
			{ timeout: 3000 }
		)
		.catch(() => {});
	await page.evaluate(() =>
		Promise.race([
			Promise.all(
				document
					.getAnimations()
					.filter(a => Number(a.effect?.getComputedTiming().endTime) < 3000)
					.map(a => a.finished.catch(() => undefined))
			).then(() => undefined),
			new Promise<undefined>(done => setTimeout(done, 3000)),
		])
	);
};

/** What axe finds wrong with the page as it is now (ISS-0079): one line for each rule broken. */
export const accessibilityFaults = async (page: Page): Promise<string[]> => {
	await settle(page);
	const { violations } = await new AxeBuilder({ page })
		.exclude("[data-dev-tools]")
		// Four times faster with the same answers; what it leaves out is frames from other sites, and there are none.
		.setLegacyMode()
		.options({ resultTypes: ["violations"] })
		.analyze();
	return violations.map(
		v =>
			`${new URL(page.url()).pathname}: ${v.id}: ${v.nodes
				.map(n => n.target.join(" "))
				.join(" | ")}`
	);
};

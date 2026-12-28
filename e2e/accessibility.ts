import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/** Text that is still fading in has a paler colour than it ends up with, so let what is moving come to rest. */
export const settle = (page: Page) =>
	page.evaluate(() =>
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

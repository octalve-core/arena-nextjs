import type { Locator } from "@playwright/test";
import type { Walkthrough } from "../harness/fixture";

/**
 * Visits every page of a role by CLICKING the links a person sees, depth first, using the browser's Back button
 * to return. A registered page that no link leads to is a dead end: it stays unticked and the run says so.
 */
export async function crawl(
	wt: Walkthrough,
	opts: { start: string[]; targets: string[]; avoid?: RegExp }
): Promise<void> {
	const { page } = wt;
	const wanted = new Set(opts.targets);
	const visited = new Set<string>([wt.path()]);

	const hrefsHere = () => wt.visibleLinks();

	const explore = async (depth: number): Promise<void> => {
		if (depth > 4) return;
		const here = wt.path();
		const next = (await hrefsHere()).filter(
			h => wanted.has(h) && !visited.has(h) && !(opts.avoid?.test(h) ?? false)
		);
		for (const href of next) {
			if (visited.has(href)) continue;
			const link: Locator = page
				.locator(`a[href='${href}']:visible, a[href='${href}/']:visible`)
				.first();
			visited.add(href);
			await wt.step(
				`Browse: ${href}`,
				`Following the link to ${href}`,
				async () => {
					await wt.click(link);
					await wt.settle();
				}
			);
			await explore(depth + 1);
			if (wt.path() !== here) await wt.back();
		}
	};
	await explore(0);
	const unreached = [...wanted].filter(t => !visited.has(t));
	if (unreached.length)
		wt.note(
			"dead-end",
			"Medium",
			`No visible link leads to: ${unreached.join(", ")} (as ${wt.role})`
		);
}

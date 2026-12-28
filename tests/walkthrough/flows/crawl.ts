import type { Locator } from "@playwright/test";
import type { Walkthrough } from "../harness/fixture";

/**
 * Visits pages by CLICKING the links a person sees, depth first, using the browser's Back button to return.
 * `from` first opens a menu entry (a click), so each section of the app is explored from its own entry point.
 * A registered page that no link leads to is a dead end: it stays unticked and the run says so.
 */
export async function crawl(
	wt: Walkthrough,
	opts: {
		from?: string;
		targets: string[];
		avoid?: RegExp;
		visited?: Set<string>;
	}
): Promise<void> {
	const { page } = wt;
	const visited = opts.visited ?? new Set<string>();
	// a target like /users/profile/[id] stands for any address with an id in that place
	const targets = opts.targets.map(t => ({
		key: t,
		re: new RegExp(
			"^" +
				t.replace(/[.*+?^${}()|\\]/g, "\\$&").replace(/\\\[id\\\]/g, "[^/]+") +
				"$"
		),
	}));
	const keyOf = (href: string) => targets.find(t => t.re.test(href))?.key;

	if (opts.from) {
		const entry = opts.from;
		await wt.step(
			`Section: ${entry}`,
			`Back to ${entry} from the menu`,
			async () => {
				await wt.click(
					page.getByRole("link", { name: entry, exact: true }).first()
				);
			}
		);
	}
	visited.add(keyOf(wt.path()) ?? wt.path());

	const explore = async (depth: number): Promise<void> => {
		if (depth > 4) return;
		const here = wt.path();
		const next = (await wt.visibleLinks()).filter(h => {
			const key = keyOf(h);
			return (
				key !== undefined &&
				!visited.has(key) &&
				!(opts.avoid?.test(h) ?? false)
			);
		});
		for (const href of next) {
			const key = keyOf(href)!;
			if (visited.has(key)) continue;
			const link: Locator = page
				.locator(`a[href='${href}']:visible, a[href='${href}/']:visible`)
				.first();
			visited.add(key);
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
}

/** At the role's last visit: pages it could not reach by clicking, a link or a button, are findings. */
export function reportUnreached(
	wt: Walkthrough,
	targets: string[],
	visited: Set<string>
): void {
	const unreached = targets.filter(t => !visited.has(t) && !wt.hasOpened(t));
	if (unreached.length)
		wt.note(
			"dead-end",
			"Medium",
			`Nothing on screen leads to: ${unreached.join(", ")} (as ${wt.role})`
		);
}

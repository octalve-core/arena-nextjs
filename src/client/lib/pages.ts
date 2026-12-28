const AROUND = 5; // pages shown around the current one
const ENDS = 2; // pages always shown at each end

/** How far "..." jumps. */
export const JUMP = AROUND;

/**
 * What the page buttons show for page `selected` (from 0) of `count`: page numbers (from 0), with "back" and
 * "forward" where pages are left out. A gap of one page is that page.
 */
export const pageItems = (
	selected: number,
	count: number
): (number | "back" | "forward")[] => {
	const first = Math.max(0, Math.min(selected - 2, count - AROUND));
	const shown = (i: number) =>
		i < ENDS || i >= count - ENDS || (i >= first && i < first + AROUND);
	const items: (number | "back" | "forward")[] = [];
	for (let i = 0; i < count; i++) {
		if (shown(i) || (shown(i - 1) && shown(i + 1))) items.push(i);
		else if (typeof items.at(-1) === "number")
			items.push(i < selected ? "back" : "forward");
	}
	return items;
};

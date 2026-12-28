import { describe, expect, it } from "vitest";
import { pageItems } from "../../src/client/lib/pages";

/** The buttons as a person reads them: pages from 1, and ... for a gap. */
const shown = (page: number, count: number) =>
	pageItems(page - 1, count)
		.map(i => (typeof i === "number" ? i + 1 : `<${i}>`))
		.join(" ");

describe("page buttons under a list (ISS-0080)", () => {
	it("shows every page while there are few", () => {
		expect(shown(1, 0)).toBe("");
		expect(shown(1, 1)).toBe("1");
		expect(shown(3, 5)).toBe("1 2 3 4 5");
		expect(shown(1, 7)).toBe("1 2 3 4 5 6 7");
	});

	it("shows a gap of one page as that page", () => {
		expect(shown(1, 8)).toBe("1 2 3 4 5 6 7 8");
	});

	it("keeps both ends and the pages around the current one", () => {
		expect(shown(1, 20)).toBe("1 2 3 4 5 <forward> 19 20");
		expect(shown(11, 20)).toBe("1 2 <back> 9 10 11 12 13 <forward> 19 20");
		expect(shown(20, 20)).toBe("1 2 <back> 16 17 18 19 20");
	});

	it("always has the current page, once", () => {
		for (let count = 1; count <= 40; count++)
			for (let page = 1; page <= count; page++) {
				const items = pageItems(page - 1, count);
				expect(items.filter(i => i === page - 1)).toHaveLength(1);
				expect(new Set(items).size).toBe(items.length);
			}
	});
});

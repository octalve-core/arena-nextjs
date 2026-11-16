import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IconButton } from "@/client/components/icon-button";

// Icon-only controls (the cog on a user row, the trash on a notification, the arrow that closes a modal) used to be
// a bare clickable <svg>: no role, no name, not reachable with Tab.
describe("IconButton", () => {
	it("is a real button with an accessible name", () => {
		const html = renderToStaticMarkup(
			h(IconButton, {
				label: "Delete notification",
				onClick: () => {},
				children: h("svg", { "aria-hidden": "true" }),
			})
		);
		expect(html).toContain("<button");
		expect(html).toContain('type="button"');
		expect(html).toContain('aria-label="Delete notification"');
		expect(html).toContain('title="Delete notification"');
	});

	it("keeps the caller's classes on the button", () => {
		const html = renderToStaticMarkup(
			h(IconButton, {
				label: "x",
				className: "text-danger me-3",
				children: h("svg"),
			})
		);
		expect(html).toContain("text-danger me-3");
	});
});

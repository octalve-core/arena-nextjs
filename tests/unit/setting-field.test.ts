import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GenCheck } from "@/client/components/setting-field";

// The agent's Settings and Enabler tabs are a long list of these. Each label must name ITS control.
const render = (props: object) =>
	renderToStaticMarkup(
		h(GenCheck, {
			state: "",
			setState: () => {},
			handleSubmit: () => () => {},
			...props,
		})
	);

describe("GenCheck (one setting with its update button)", () => {
	it("ties the label to its own number field", () => {
		const html = render({
			type: "mtnCommission",
			label: "MTN commission",
			input: true,
			percentage: true,
		});
		expect(html).toContain('<label for="setting-mtnCommission"');
		expect(html).toMatch(/<input[^>]*id="setting-mtnCommission"/);
	});

	it("ties the label to its own choice, and two settings never share an id", () => {
		const a = render({ type: "resellerUpgrade", label: "Reseller upgrade" });
		const b = render({ type: "transferFund", label: "Transfer fund" });
		expect(a).toContain('<label for="setting-resellerUpgrade"');
		expect(a).toMatch(/<select[^>]*id="setting-resellerUpgrade"/);
		expect(b).toMatch(/<select[^>]*id="setting-transferFund"/);
		expect(a).not.toContain('id="setting-transferFund"');
		expect(a).not.toContain('id="Price"');
	});

	it("offers Enabled/Disabled unless other choices are given", () => {
		expect(render({ type: "x", label: "X" })).toContain(">Enabled</option>");
		const html = render({
			type: "y",
			label: "Y",
			arr: [{ value: "fixed", title: "Fixed" }],
		});
		expect(html).toContain('<option value="fixed">Fixed</option>');
		expect(html).not.toContain(">Enabled</option>");
	});
});

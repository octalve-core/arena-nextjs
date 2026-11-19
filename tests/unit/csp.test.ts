import { describe, expect, it } from "vitest";
import {
	buildCsp,
	cspHeaders,
	cspMode,
	PROVIDER_HOSTS,
	REPORT_PATH,
} from "@/shared/csp";

const directive = (policy: string, name: string) =>
	policy
		.split("; ")
		.find(d => d.startsWith(`${name} `))
		?.split(" ")
		.slice(1) ?? [];

describe("Content-Security-Policy", () => {
	const production = { NODE_ENV: "production" };

	it("reports only by default, enforces when asked, and can be switched off", () => {
		expect(cspMode({})).toBe("report-only");
		expect(cspMode({ CSP_MODE: "ENFORCE" })).toBe("enforce");
		expect(cspMode({ CSP_MODE: "off" })).toBe("off");
		expect(cspMode({ CSP_MODE: "typo" })).toBe("report-only"); // a typo never silently blocks nor silently disables
		expect(cspHeaders({ ...production })[0].key).toBe(
			"Content-Security-Policy-Report-Only"
		);
		expect(cspHeaders({ ...production, CSP_MODE: "enforce" })[0].key).toBe(
			"Content-Security-Policy"
		);
		expect(cspHeaders({ CSP_MODE: "off" })).toEqual([]);
	});

	it("lists every payment provider's hosts for scripts, frames and connections", () => {
		const policy = buildCsp(production);
		for (const host of Object.values(PROVIDER_HOSTS).flat()) {
			expect(directive(policy, "script-src")).toContain(host);
			expect(directive(policy, "frame-src")).toContain(host);
			expect(directive(policy, "connect-src")).toContain(host);
		}
	});

	it("names the exact hosts the three widgets are known to load from (not just whatever the list holds)", () => {
		const policy = buildCsp(production);
		for (const host of [
			"https://js.paystack.co", // react-paystack's script
			"https://checkout.paystack.com", // its frame
			"https://checkout.flutterwave.com", // flutterwave-react-v3
			"https://sdk.monnify.com", // monnify-js
		])
			expect(
				directive(policy, "script-src").concat(directive(policy, "frame-src"))
			).toContain(host);
		expect(directive(policy, "script-src")).toEqual(
			expect.arrayContaining([
				"https://js.paystack.co",
				"https://checkout.flutterwave.com",
				"https://sdk.monnify.com",
			])
		);
	});

	it("lets the pages fetch the Google Fonts they use (seen in the walkthrough's report-only run)", () => {
		const connect = directive(buildCsp(production), "connect-src");
		expect(connect).toContain("https://fonts.googleapis.com");
		expect(connect).toContain("https://fonts.gstatic.com");
		expect(directive(buildCsp(production), "font-src")).toContain(
			"https://fonts.gstatic.com"
		);
		expect(directive(buildCsp(production), "style-src")).toContain(
			"https://fonts.googleapis.com"
		);
	});

	it("shuts the doors that do not need to be open", () => {
		const policy = buildCsp(production);
		expect(directive(policy, "default-src")).toEqual(["'self'"]);
		expect(directive(policy, "object-src")).toEqual(["'none'"]);
		expect(directive(policy, "base-uri")).toEqual(["'self'"]);
		expect(directive(policy, "form-action")).toEqual(["'self'"]);
		expect(directive(policy, "frame-ancestors")).toEqual(["'self'"]);
		expect(directive(policy, "script-src")).not.toContain("*");
		expect(directive(policy, "script-src")).not.toContain("https:");
	});

	it("allows eval only while developing", () => {
		expect(directive(buildCsp(production), "script-src")).not.toContain(
			"'unsafe-eval'"
		);
		expect(
			directive(buildCsp({ NODE_ENV: "development" }), "script-src")
		).toContain("'unsafe-eval'");
	});

	it("allows the API origin when the UI is told to call another one, and ignores a bad value", () => {
		const policy = buildCsp({
			...production,
			NEXT_PUBLIC_BASE_URL: "https://api.example.com/v1",
		});
		expect(directive(policy, "connect-src")).toContain(
			"https://api.example.com"
		);
		expect(
			directive(
				buildCsp({ ...production, NEXT_PUBLIC_BASE_URL: "not a url" }),
				"connect-src"
			)
		).not.toContain("not");
	});

	it("says where violations are reported, in both the old and the new way", () => {
		const policy = buildCsp(production);
		expect(directive(policy, "report-uri")).toEqual([REPORT_PATH]);
		expect(directive(policy, "report-to")).toEqual(["csp"]);
		expect(cspHeaders(production)[1]).toEqual({
			key: "Reporting-Endpoints",
			value: `csp="${REPORT_PATH}"`,
		});
	});
});

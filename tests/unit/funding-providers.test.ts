import { describe, expect, it } from "vitest";
import { isFundingProvider } from "../../src/server/lib/funding-providers";

describe("funding providers", () => {
	it("knows every provider the agent can open, in any letter case", () => {
		for (const name of [
			"monnify",
			"Flutterwave",
			"PAYSTACK",
			"cebiz",
			"manual",
		])
			expect(isFundingProvider(name)).toBe(true);
	});
	it("refuses anything else", () => {
		for (const name of ["", "stripe", undefined, null, 5, ["monnify"]])
			expect(isFundingProvider(name)).toBe(false);
	});
});

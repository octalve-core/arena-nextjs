import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { paystackBaseUrl } from "../../src/server/lib/paystack";

const saved = process.env.PAYSTACK_API_ENDPOINT;
afterEach(() => {
	if (saved === undefined) delete process.env.PAYSTACK_API_ENDPOINT;
	else process.env.PAYSTACK_API_ENDPOINT = saved;
});

describe("where Paystack is called", () => {
	it("is the real service unless an endpoint is configured", () => {
		delete process.env.PAYSTACK_API_ENDPOINT;
		expect(paystackBaseUrl()).toBe("https://api.paystack.co");
		process.env.PAYSTACK_API_ENDPOINT = "http://127.0.0.1:4010/paystack";
		expect(paystackBaseUrl()).toBe("http://127.0.0.1:4010/paystack");
	});

	it("is the only place the address is written in server code", () => {
		const files = [
			"src/server/modules/user/user.controller.ts",
			"src/server/modules/wallet/wallet.controller.ts",
			"src/server/modules/airtime/airtime-converter.controller.ts",
		];
		for (const f of files) {
			const live = readFileSync(f, "utf8")
				.split("\n")
				.filter(l => !l.trim().startsWith("//"))
				.filter(l => l.includes("baseURL"));
			for (const l of live) expect(l, f).not.toContain("api.paystack.co");
		}
	});
});

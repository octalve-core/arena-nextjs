import { describe, expect, it } from "vitest";
import { providerRefused } from "@/server/lib/provider-outcome";

// ISS-0069: money goes back at once only when the provider certainly did not take the order.
const answered = (status: number) => ({ response: { status, data: {} } });
const failed = (code: string) => ({ code, message: code });

describe("providerRefused", () => {
	it.each([400, 401, 403, 404, 422, 429])("an answer of %i refuses", status => {
		expect(providerRefused(answered(status))).toBe(true);
	});

	it.each([408, 409, 500, 502, 503, 504])(
		"an answer of %i settles nothing",
		status => {
			expect(providerRefused(answered(status))).toBe(false);
		}
	);

	it.each([
		"ECONNREFUSED",
		"ENOTFOUND",
		"EAI_AGAIN",
		"ERR_INVALID_URL",
		"CERT_HAS_EXPIRED",
	])("%s: nothing was ever sent", code => {
		expect(providerRefused(failed(code))).toBe(true);
	});

	it.each(["ECONNRESET", "ECONNABORTED", "ETIMEDOUT", "EPIPE", "ERR_NETWORK"])(
		"%s: the order may have arrived",
		code => {
			expect(providerRefused(failed(code))).toBe(false);
		}
	);

	it("an error that says nothing at all settles nothing", () => {
		expect(providerRefused(new Error("boom"))).toBe(false);
		expect(providerRefused(undefined)).toBe(false);
	});
});

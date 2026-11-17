import { describe, expect, it } from "vitest";
import { selfOrigin } from "@/server/lib/self-url";

// ISS-0028: the server called its own API at https://<Host header>, which failed on 127.0.0.1 and let the caller
// choose where the request (with their token) went.
describe("selfOrigin", () => {
	it("uses the configured site origin, without a trailing slash", () => {
		expect(selfOrigin({ BACKEND_ENDPOINT: "https://shop.example.ng/" })).toBe(
			"https://shop.example.ng"
		);
		expect(selfOrigin({ BACKEND_ENDPOINT: " http://127.0.0.1:3300 " })).toBe(
			"http://127.0.0.1:3300"
		);
	});

	it("falls back to this process on the loopback address and its own port", () => {
		expect(selfOrigin({ PORT: "3300" })).toBe("http://127.0.0.1:3300");
		expect(selfOrigin({})).toBe("http://127.0.0.1:3000");
		expect(selfOrigin({ BACKEND_ENDPOINT: "  " })).toBe(
			"http://127.0.0.1:3000"
		);
	});
});

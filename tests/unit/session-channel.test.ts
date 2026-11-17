import axios from "axios";
import { beforeEach, describe, expect, it } from "vitest";
import { SetAuthToken, SetDefaultHeaders } from "@/client/store/Config";

// ISS-0026: login stored the session token under the channel of the login request (no header yet, so "auth"), while
// every later request named "webuser" and was checked against that other channel's record.
describe("browser session channel", () => {
	beforeEach(() => {
		delete axios.defaults.headers.common["frontend-source"];
		delete axios.defaults.headers.common["Authorization"];
	});

	it("names its channel before sign-in, so the login request and the later requests agree", () => {
		SetDefaultHeaders();
		expect(axios.defaults.headers.common["frontend-source"]).toBe("webuser");
	});

	it("keeps the channel when a token is set and when it is cleared (sign-out, then sign-in again)", () => {
		SetDefaultHeaders();
		SetAuthToken("a.b.c");
		expect(axios.defaults.headers.common["Authorization"]).toBe("a.b.c");
		expect(axios.defaults.headers.common["frontend-source"]).toBe("webuser");
		SetAuthToken(undefined);
		expect(axios.defaults.headers.common["Authorization"]).toBeUndefined();
		expect(axios.defaults.headers.common["frontend-source"]).toBe("webuser");
	});
});

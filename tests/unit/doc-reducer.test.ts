import { describe, expect, it } from "vitest";
import { docReducer } from "@/client/store/Reducer/SettingsReducer";
import { GET_DOC, GENERATE_DOC } from "@/client/store/Actions/ActionTypes";

describe("docReducer", () => {
	it("GET_DOC with data: null means 'no key yet', not 'the whole response is the key'", () => {
		const state = docReducer(undefined, {
			type: GET_DOC,
			payload: { msg: "You have not generated any api key yet", data: null },
		});
		expect(state.doc).toBeNull();
	});

	it("GET_DOC with a key stores the key", () => {
		const state = docReducer(undefined, {
			type: GET_DOC,
			payload: { msg: "ok", data: { live_key: "sk_live_x" } },
		});
		expect(state.doc).toEqual({ live_key: "sk_live_x" });
	});

	it("GENERATE_DOC is unchanged", () => {
		const state = docReducer(undefined, {
			type: GENERATE_DOC,
			payload: { msg: "ok", data: { live_key: "sk_live_y" } },
		});
		expect(state.doc).toEqual({ live_key: "sk_live_y" });
		expect(state.isGen).toBe(true);
	});
});

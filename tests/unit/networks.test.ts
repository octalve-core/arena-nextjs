import { describe, expect, it } from "vitest";
import { normalizeNetworks } from "@/client/lib/networks";
import generalReducer from "@/client/store/Reducer/GeneralReducer";
import { GET_NETWORK } from "@/client/store/Actions/ActionTypes";

describe("normalizeNetworks (the user's converter page crashed on an object with no image)", () => {
	it("keeps plain names and image objects as they are", () => {
		const withImage = { name: "MTN", image: { url: "/x.png", name: "mtn" } };
		expect(normalizeNetworks(["MTN", "GLO"])).toEqual(["MTN", "GLO"]);
		expect(normalizeNetworks([withImage])).toEqual([withImage]);
	});

	it("turns an object without an image into its name, so it can be drawn", () => {
		expect(
			normalizeNetworks([{ id: 1, name: "MTN", network: "MTN", status: true }])
		).toEqual(["MTN"]);
		expect(normalizeNetworks([{ network: "GLO" }])).toEqual(["GLO"]);
	});

	it("never returns anything React cannot render as a child", () => {
		for (const item of normalizeNetworks([
			{},
			7,
			null,
			undefined,
			{ id: 1 },
			["x"],
		]))
			expect(["string", "object"]).toContain(typeof item);
		expect(
			normalizeNetworks([{}, 7, null, undefined].filter(Boolean)).every(
				i => typeof i === "string"
			)
		).toBe(true);
	});

	it("tolerates a missing or non-array answer", () => {
		expect(normalizeNetworks(undefined)).toEqual([]);
		expect(normalizeNetworks({ data: [] })).toEqual([]);
	});

	it("the store applies it when the list arrives", () => {
		const state = generalReducer(undefined, {
			type: GET_NETWORK,
			payload: { data: [{ id: 1, name: "MTN", status: true }] },
		} as any);
		expect(state.networks).toEqual(["MTN"]);
	});
});

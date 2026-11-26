import { describe, expect, it } from "vitest";
import { idOf } from "@/server/repositories/ids";

const ID = "6b07c5bdaa8bfe6fb02e3555";

describe("idOf", () => {
	it("a 24-character lowercase hexadecimal text is an id", () => {
		expect(idOf(ID)).toBe(ID);
	});

	it.each([
		"",
		"6B07C5BDAA8BFE6FB02E3555", // capitals
		"6b07c5bdaa8bfe6fb02e35", // short
		"6b07c5bdaa8bfe6fb02e3555a", // long
		"6b07c5bdaa8bfe6fb02e355z",
	])("%j is not one", text => {
		expect(idOf(text)).toBeNull();
	});

	it("an object with a toString that gives an id is one (an ObjectId)", () => {
		expect(idOf({ toString: () => ID })).toBe(ID);
	});

	it("a record stands for its own _id, as Mongoose cast one given where an id belongs", () => {
		expect(idOf({ _id: ID, url: "https://x.test/a.png" })).toBe(ID);
		expect(idOf({ _id: { toString: () => ID } })).toBe(ID);
	});

	it("a record whose _id is not an id names nobody", () => {
		expect(idOf({ _id: "nope" })).toBeNull();
		expect(idOf({ _id: { $ne: "" } })).toBeNull();
		expect(idOf({ _id: undefined })).toBeNull();
	});

	it("only one level of record is followed", () => {
		expect(idOf({ _id: { _id: ID } })).toBeNull();
	});

	it("an operator object, an array, a number, null and undefined are never ids", () => {
		expect(idOf({ $ne: "" })).toBeNull();
		expect(idOf({ $in: [ID] })).toBeNull();
		expect(idOf(12)).toBeNull();
		expect(idOf(null)).toBeNull();
		expect(idOf(undefined)).toBeNull();
	});
});

describe("idOf as a callback", () => {
	it("works in a map (the index is not an option)", () => {
		expect([{ _id: ID }, { _id: ID }, { _id: ID }].map(idOf)).toEqual([
			ID,
			ID,
			ID,
		]);
		expect([ID, "x", { _id: ID }].map(idOf)).toEqual([ID, null, ID]);
	});
});

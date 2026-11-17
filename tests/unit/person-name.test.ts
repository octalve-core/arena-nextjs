import { describe, expect, it } from "vitest";
import { personName } from "../../src/client/lib/person";

describe("a person's name in the agent's screens", () => {
	it("is last name then first name", () => {
		expect(personName({ firstName: "Ada", lastName: "Owner" })).toBe(
			"Owner Ada"
		);
	});

	it("shows the person it is given, not someone else", () => {
		const receiver = { firstName: "Ada", lastName: "Owner" };
		const sender = { firstName: "Tunde", lastName: "Bello" };
		expect(personName(receiver)).not.toContain(sender.firstName);
	});

	it("never prints undefined for a missing part or a missing person", () => {
		expect(personName({ lastName: "Owner" })).toBe("Owner");
		expect(personName({ firstName: "Ada" })).toBe("Ada");
		expect(personName(null)).toBe("");
		expect(personName(undefined)).toBe("");
	});
});

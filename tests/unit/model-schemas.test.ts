import { describe, expect, it } from "vitest";
import UseCaseModel from "@/server/models/use-case.model";

// ISS-0012: each of these keys was defined twice in the literal and only the last definition took effect.
// The duplicates are gone; these tests pin down the definition that actually applies (a duplicate would be
// a TypeScript error again, so the compiler guards the rest).
describe("schemas after removing duplicate keys (ISS-0012)", () => {
	it("use-case.referralBonus is the enable/disable string the settings route and referral code read", () => {
		const path = UseCaseModel.schema.path("referralBonus") as any;
		expect(path.instance).toBe("String");
		expect(path.options.default).toBe("enable");
	});
});

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// ISS-0012: each of these keys was defined twice in the literal and only the last definition took effect.
// The duplicates are gone; this pins down the definition that actually applies, in the PostgreSQL schema now.
describe("schemas after removing duplicate keys (ISS-0012)", () => {
	it("use-case.referralBonus is the enable/disable string the settings route and referral code read", () => {
		const schema = fs.readFileSync(
			path.resolve(import.meta.dirname, "../../prisma/schema.prisma"),
			"utf8"
		);
		const useCase = schema.match(/model UseCase \{[\s\S]*?\n\}/)?.[0] ?? "";
		expect(useCase).toMatch(
			/\n\s+referralBonus\s+String\s+@default\("enable"\)/
		);
	});
});

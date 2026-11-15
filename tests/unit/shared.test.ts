import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { numberWithCommas } from "@/shared/format";
import { isPrivilege, PRIVILEGES } from "@/shared/constants";

describe("shared/format", () => {
	it("groups thousands", () => {
		expect(numberWithCommas(1234567)).toBe("1,234,567");
		expect(numberWithCommas("1000.50")).toBe("1,000.50");
		expect(numberWithCommas(12)).toBe("12");
	});
	it("accepts a custom separator", () => {
		expect(numberWithCommas(1234567, " ")).toBe("1 234 567");
	});
});

describe("shared/constants", () => {
	it("recognises privileges", () => {
		for (const p of PRIVILEGES) expect(isPrivilege(p)).toBe(true);
		expect(isPrivilege("root")).toBe(false);
		expect(isPrivilege(undefined)).toBe(false);
	});
});

describe("src/shared boundary", () => {
	it("never imports from client/ or server/ (it must run in both)", () => {
		const dir = path.resolve(__dirname, "../../src/shared");
		const offenders: string[] = [];
		for (const file of fs.readdirSync(dir)) {
			const source = fs.readFileSync(path.join(dir, file), "utf8");
			if (/from\s+["'](@\/(client|server)|\.\.\/(client|server))/.test(source))
				offenders.push(file);
		}
		expect(offenders).toEqual([]);
	});
});

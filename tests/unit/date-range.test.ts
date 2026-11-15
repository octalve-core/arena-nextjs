import { describe, expect, it } from "vitest";
import moment from "moment";
import { dayRangeFor } from "@/server/lib/date-range";

describe("dayRangeFor (ISS-0003)", () => {
	it("is a half-open range of exactly one day, from before to after (the legacy bounds were reversed)", () => {
		const r = dayRangeFor("2026-11-15")!;
		expect(new Date(r.from).getTime()).toBeLessThan(new Date(r.to).getTime());
		expect(new Date(r.to).getTime() - new Date(r.from).getTime()).toBe(
			24 * 3600 * 1000
		);
	});

	it("uses the same day boundary as the day/week/month presets (startOf minus one hour)", () => {
		const preset = moment("2026-11-15")
			.startOf("day")
			.subtract(1, "hour")
			.toISOString();
		expect(dayRangeFor("2026-11-15")!.from).toBe(preset);
	});

	it("contains a timestamp from that day and excludes the next day", () => {
		const r = dayRangeFor("2026-11-15")!;
		const inside = moment("2026-11-15").add(12, "hours").toISOString();
		const nextDay = moment("2026-11-16").add(12, "hours").toISOString();
		expect(inside >= r.from && inside < r.to).toBe(true);
		expect(nextDay >= r.to).toBe(true);
	});

	it("is null for something that is not a date", () => {
		expect(dayRangeFor("not a date")).toBeNull();
		expect(dayRangeFor("")).toBeNull();
	});
});

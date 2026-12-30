import { describe, expect, it } from "vitest";
import moment from "moment";
import { dayRangeFor, reportRange } from "@/server/lib/date-range";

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

describe("reportRange (ISS-0073)", () => {
	it("is a half-open range from Nigerian midnight to Nigerian midnight", () => {
		expect(reportRange("day", "2026-12-30")).toEqual({
			from: "2026-12-29T23:00:00.000Z",
			to: "2026-12-30T23:00:00.000Z",
		});
		expect(reportRange("month", "2026-12")).toEqual({
			from: "2026-11-30T23:00:00.000Z",
			to: "2026-12-31T23:00:00.000Z",
		});
		expect(reportRange("year", "2026")).toEqual({
			from: "2025-12-31T23:00:00.000Z",
			to: "2026-12-31T23:00:00.000Z",
		});
	});

	it("knows the calendar: leap days, and the days a month does not have", () => {
		expect(reportRange("day", "2028-02-29")).not.toBeNull();
		expect(reportRange("month", "2028-02")!.to).toBe(
			"2028-02-29T23:00:00.000Z"
		);
		for (const bad of ["2026-02-29", "2026-04-31", "2026-00-10", "2026-01-00"])
			expect(reportRange("day", bad), bad).toBeNull();
		expect(reportRange("month", "2026-13")).toBeNull();
	});

	it("is null for anything written another way", () => {
		expect(reportRange("day", "2026-12")).toBeNull();
		expect(reportRange("month", "2026-12-30")).toBeNull();
		expect(reportRange("year", "0026")).toBeNull();
		expect(reportRange("day", "")).toBeNull();
		expect(reportRange("day", undefined as any)).toBeNull();
		expect(reportRange("week" as any, "2026-12-30")).toBeNull();
	});
});

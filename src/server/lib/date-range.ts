import moment from "moment";

/**
 * The calendar day named by `date` as a half-open range `[from, to)`, on the same day boundaries the
 * day/week/month presets use (`startOf(unit)` minus one hour: Nigerian midnight in UTC). `null` when `date`
 * is not a date. (ISS-0003: the concrete-date filter threw, and its bounds were the wrong way round.)
 */
export function dayRangeFor(date: string): { from: string; to: string } | null {
	const day = moment(date);
	if (!day.isValid()) return null;
	const from = day.clone().startOf("day").subtract(1, "hour");
	return {
		from: from.toISOString(),
		to: from.clone().add(1, "day").toISOString(),
	};
}

export type ReportPeriod = "day" | "month" | "year";

const WRITTEN: Record<ReportPeriod, RegExp> = {
	day: /^(\d{4})-(\d{2})-(\d{2})$/,
	month: /^(\d{4})-(\d{2})$/,
	year: /^(\d{4})$/,
};
const HOUR = 60 * 60 * 1000;

/**
 * The day (`2026-12-30`), month (`2026-12`) or year (`2026`) named by `date` as a half-open range `[from, to)`, by
 * the clock the statistics use: UTC plus one hour, all year (postgres/periods.ts). Worked out in UTC, so it does not
 * depend on the time zone the server happens to run in. `null` when it is not written that way, or is not in the
 * calendar (`2026-02-30`).
 */
export function reportRange(
	period: ReportPeriod,
	date: string
): { from: string; to: string } | null {
	const parts = WRITTEN[period]?.exec(String(date ?? ""));
	if (!parts) return null;
	const [year, month = 1, day = 1] = parts.slice(1).map(Number);
	if (year < 2000) return null; // before there was anything to report (and Date.UTC reads 0 to 99 as 1900 onwards)
	const start = new Date(Date.UTC(year, month - 1, day));
	if (start.getUTCMonth() !== month - 1 || start.getUTCDate() !== day)
		return null;
	const end =
		period === "day"
			? Date.UTC(year, month - 1, day + 1)
			: period === "month"
				? Date.UTC(year, month, 1)
				: Date.UTC(year + 1, 0, 1);
	return {
		from: new Date(start.getTime() - HOUR).toISOString(),
		to: new Date(end - HOUR).toISOString(),
	};
}

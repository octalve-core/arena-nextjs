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

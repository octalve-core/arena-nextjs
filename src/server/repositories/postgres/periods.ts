import { Prisma } from "../../lib/prisma";

/**
 * Totals per month, per day of the year and per week, the way MongoDB's `$month`, `$dayOfYear`, `$week` and `$year`
 * gave them with `timezone: "+01"` (the dashboards and statistics, ADR 0015 rule 6).
 *
 *   - the clock is UTC plus one hour, fixed (no daylight saving, which is what "+01" meant to MongoDB);
 *   - a week starts on Sunday and week 1 starts on the first Sunday of the year; the days before it are week 0
 *     (`$week`, C's `%U`): floor((day of year - 1 + 7 - day of week) / 7), day of week 0 = Sunday. This is not
 *     PostgreSQL's `week` (ISO) nor `to_char(..., 'WW')`.
 */
export type Part = "day" | "week" | "month" | "year";

/** The local (+01) date and time of a `timestamptz` column: a name the statement chooses, never a caller's text. */
const LOCAL = Prisma.sql`(created_at AT TIME ZONE 'UTC') + interval '1 hour'`;

const PARTS: Record<Part, Prisma.Sql> = {
	year: Prisma.sql`EXTRACT(YEAR FROM l)::int`,
	month: Prisma.sql`EXTRACT(MONTH FROM l)::int`,
	day: Prisma.sql`EXTRACT(DOY FROM l)::int`,
	week: Prisma.sql`FLOOR((EXTRACT(DOY FROM l)::int - 1 + 7 - EXTRACT(DOW FROM l)::int) / 7.0)::int`,
};

/** Money columns that may be summed: a fixed list, so a statement never has a caller's text in it. */
const VALUES = {
	amount: Prisma.sql`amount`,
	profit: Prisma.sql`profit`,
} as const;

export interface PeriodRow {
	_id: Record<string, number>;
	total: number;
	count: number;
}

/**
 * `SELECT <parts>, SUM(value), COUNT(*)` over the rows of `table` that satisfy `where`, grouped by the parts, in
 * the shape the aggregation pipelines answered with: `{ _id: { month, year }, total, count }`, oldest first.
 */
export async function totalsBy(
	exec: Pick<Prisma.TransactionClient, "$queryRaw">,
	table: "transactions" | "pending_histories",
	where: Prisma.Sql,
	parts: Part[],
	value: keyof typeof VALUES = "amount"
): Promise<PeriodRow[]> {
	if (!(table in TABLES)) throw new Error("Unknown table");
	const keys = parts.map(
		(part, i) => Prisma.sql`${PARTS[part]} AS ${Prisma.raw(`k${i}`)}`
	);
	const groups = parts.map((_part, i) => Prisma.raw(`k${i}`));
	const order = parts
		.map((part, i) => [part, i] as const)
		.sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b))
		.map(([, i]) => Prisma.raw(`k${i}`));
	const rows = await exec.$queryRaw<Record<string, any>[]>(Prisma.sql`
		SELECT ${Prisma.join(keys)}, SUM(${VALUES[value]}) AS total, COUNT(*)::int AS count
		FROM (
			SELECT ${VALUES[value]}, ${LOCAL} AS l FROM ${TABLES[table]} WHERE ${where}
		) rows
		GROUP BY ${Prisma.join(groups)}
		ORDER BY ${Prisma.join(order)}`);
	return rows.map(row => ({
		_id: Object.fromEntries(
			parts.map((part, i) => [part, Number(row[`k${i}`])])
		),
		total: Math.round(Number(row.total ?? 0) * 100) / 100,
		count: Number(row.count),
	}));
}

const TABLES = {
	transactions: Prisma.sql`transactions`,
	pending_histories: Prisma.sql`pending_histories`,
} as const;
/** Oldest first: the year, then the month, week or day within it. */
const ORDER: Part[] = ["year", "month", "week", "day"];

import { Prisma } from "../../lib/prisma";

/**
 * How a value crosses between the code above the repositories (numbers, plain objects) and PostgreSQL (`numeric`
 * columns). Shared by every PostgreSQL repository, so that money is converted in exactly one way.
 */

/**
 * An amount to bind in a statement: exact, rounded to the two places the column holds (half away from zero, as
 * the column itself rounds), never a JavaScript double carried into the database. A value that is not a finite number
 * is refused rather than written as NaN or Infinity.
 */
export const money = (amount: unknown): Prisma.Decimal => {
	const n = typeof amount === "string" ? Number(amount) : (amount as number);
	if (typeof n !== "number" || !Number.isFinite(n))
		throw new TypeError("An amount must be a finite number");
	return new Prisma.Decimal(n).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
};

/** A `numeric` value as a number, rounded to two places (0 when missing), as the repositories above expect it. */
export const num = (value: unknown): number =>
	value === null || value === undefined
		? 0
		: Math.round(Number(value) * 100) / 100;

/** The listed money fields of a row as numbers. */
export const balances = <K extends string>(
	row: Record<string, unknown>,
	keys: readonly K[]
): Record<K, number> =>
	Object.fromEntries(keys.map(key => [key, num(row[key])])) as Record<
		K,
		number
	>;

/**
 * A record the way a Mongoose document looked from outside: its fields, and `toObject()` for a copy of them.
 * `toJSON()` is what a response is made with; it is where a field that must never leave is dropped or reduced
 * (ISS-0050), the counterpart of the `toJSON` transform on the Mongoose model. Both are non-enumerable, so
 * spreading the record (`{ ...fieldsOf(record) }`) gives the fields and only the fields, as `_doc` did.
 */
export const plain = <T extends Record<string, any>>(
	fields: T,
	toJSON: (json: T) => Record<string, any> = json => json
): T & { toObject(): T; toJSON(): Record<string, any> } => {
	const record = { ...fields } as T & {
		toObject(): T;
		toJSON(): Record<string, any>;
	};
	Object.defineProperty(record, "toObject", {
		value: () => ({ ...fields }),
		enumerable: false,
	});
	Object.defineProperty(record, "toJSON", {
		value: () => toJSON({ ...fields }),
		enumerable: false,
	});
	return record;
};

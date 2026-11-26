import { randomBytes } from "node:crypto";
import { Prisma } from "../../lib/prisma";
import { idOf } from "../ids";

/**
 * How a value crosses between the code above the repositories (numbers, plain objects) and PostgreSQL (`numeric`
 * columns). Shared by every PostgreSQL repository, so that money is converted in exactly one way.
 */

/**
 * An amount to bind in a statement: exact, rounded to the two places the column holds (half away from zero, as
 * the column itself rounds), never a JavaScript double carried into the database. A value that is not a finite number
 * is refused rather than written as NaN or Infinity.
 */
/** The first amount a `numeric(14,2)` column cannot hold. */
export const MAX_AMOUNT = 1e12;

export const money = (amount: unknown): Prisma.Decimal => {
	const n = typeof amount === "string" ? Number(amount) : (amount as number);
	if (typeof n !== "number" || !Number.isFinite(n))
		throw new TypeError("An amount must be a finite number");
	// numeric(14,2) holds 12 digits before the point: a larger amount is refused here, in words, not by the database
	if (Math.abs(n) >= MAX_AMOUNT)
		throw new RangeError("An amount is larger than the system holds");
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
	// Both read the record as it is NOW, not as it was made: a caller that fills in a built record after saving it
	// (`Object.assign(doc, saved)`) sees the new fields in its JSON.
	Object.defineProperty(record, "toObject", {
		value: () => ({ ...record }),
		enumerable: false,
	});
	Object.defineProperty(record, "toJSON", {
		value: () => toJSON({ ...record }),
		enumerable: false,
	});
	return record;
};

/**
 * A stored row as the code above the repositories saw a Mongoose document: its fields under the names they had
 * (`renames` maps a column's field to the old path: `userId` -> `user`), every `numeric` as a number, and an `_id`.
 * Copies only what is in the row, so a field a query did not select is not invented. Pass `toJSON` for a record that
 * has something to hide from a response.
 */
export const recordOf = (
	row: Record<string, any> | null | undefined,
	renames: Record<string, string> = {},
	toJSON?: (json: Record<string, any>) => Record<string, any>
) => {
	if (!row) return null;
	const fields: Record<string, any> = { _id: row.id };
	for (const [key, value] of Object.entries(row)) {
		// The primary key is `_id` (a Mongoose document's JSON had no `id` beside it); a column called `id` in the
		// model's own paths (a content's file id, a notification's reference) arrives renamed from its column.
		if (key === "id") continue;
		fields[renames[key] ?? key] = Prisma.Decimal.isDecimal(value)
			? num(value)
			: value;
	}
	return plain(fields, toJSON);
};

/**
 * `?page=&limit=` the way `APIfeatures` read them (page 1 and 10 per page by default), with the page size capped:
 * `?limit=1000000000` used to ask the database for everything.
 */
export const MAX_PAGE_SIZE = 500;
export const pageOf = (requestQuery: Record<string, unknown> | undefined) => {
	const page = Number(requestQuery?.page) * 1 || 1;
	const limit = Math.min(Number(requestQuery?.limit) * 1 || 10, MAX_PAGE_SIZE);
	return {
		skip: Math.max(0, Math.floor((page - 1) * Math.max(1, limit))),
		take: Math.max(1, Math.floor(limit)),
	};
};

/**
 * `?sort=-createdAt,amount` as an ORDER BY over the fields a list may be sorted by (`allowed`: the request's name ->
 * the Prisma field). A name that is not listed is ignored, never passed on: a request cannot sort by (and so probe) a
 * column the list does not offer. `id` always breaks ties, so a page boundary never repeats or skips a row.
 */
export const orderBy = (
	requestQuery: Record<string, unknown> | undefined,
	fallback: string,
	allowed: Record<string, string>
): Record<string, "asc" | "desc">[] => {
	const parse = (text: string) => {
		const out: Record<string, "asc" | "desc">[] = [];
		for (const token of text.split(/\s+/).filter(Boolean)) {
			const descending = token.startsWith("-");
			const name = descending ? token.slice(1) : token;
			// An own property only: `constructor` and `__proto__` are not fields.
			const field = Object.hasOwn(allowed, name) ? allowed[name] : undefined;
			if (field && !out.some(o => field in o))
				out.push({ [field]: descending ? "desc" : "asc" });
		}
		return out;
	};
	const raw = requestQuery?.sort;
	const asked = Array.isArray(raw)
		? raw.join(" ")
		: typeof raw === "string"
			? raw.split(",").join(" ")
			: "";
	const out = parse(asked);
	return [...(out.length ? out : parse(fallback)), { id: "desc" }];
};

/**
 * A word to give to Prisma's `contains`, so that `%`, `_` and `\` in it are letters. Prisma passes the text to
 * ILIKE as it is, so the wildcards of a search box ("50%") would otherwise match anything.
 */
export const likeText = (word: unknown): string =>
	String(word).replace(/[\\%_]/g, "\\$&");

/** Which fields of an object a write may set, and how each is stored (the paths a Mongoose document had). */
export interface WriteSpec {
	money?: readonly string[];
	plain?: readonly string[];
	/**
	 * Text columns, cast as Mongoose cast a String path: text stays, a number or a boolean becomes its text, anything
	 * else (an object, an array) is an error. `trim` lists the ones whose surrounding spaces go (`trim: true` in the
	 * model).
	 */
	text?: readonly string[];
	trim?: readonly string[];
	/** Moments: a Date, an ISO text or a number of milliseconds (`Date.now()`); anything else is an error. */
	dates?: readonly string[];
	json?: readonly string[];
	/** a reference: the old path -> the column's field (`user` -> `userId`). It must be an id. */
	ids?: Record<string, string>;
}

/**
 * The columns a write sets, from an object keyed by the old paths. Anything not in the spec is dropped, as Mongoose's
 * strict schema dropped it (so a request cannot set a column it was never meant to); a reference that is no id is an
 * error, as Mongoose's cast was; a JSON field given `null` is SQL NULL.
 */
export const writeColumns = (
	data: Record<string, any>,
	spec: WriteSpec
): Record<string, any> => {
	const out: Record<string, any> = {};
	for (const key of spec.money ?? [])
		if (data[key] !== undefined) out[key] = money(data[key]);
	for (const key of spec.plain ?? [])
		if (data[key] !== undefined) out[key] = data[key];
	for (const key of spec.text ?? []) {
		const value = data[key];
		if (value === undefined) continue;
		if (typeof value === "object" && value !== null)
			throw new TypeError(`"${key}" must be text`);
		const asText = value === null ? null : String(value);
		out[key] =
			asText !== null && spec.trim?.includes(key) ? asText.trim() : asText;
	}
	for (const key of spec.dates ?? []) {
		const value = data[key];
		if (value === undefined || value === null) continue;
		const at = new Date(value);
		if (Number.isNaN(at.getTime()))
			throw new TypeError(`"${key}" must be a date`);
		out[key] = at;
	}
	for (const key of spec.json ?? [])
		if (data[key] !== undefined)
			out[key] =
				data[key] === null
					? Prisma.DbNull
					: (data[key] as Prisma.InputJsonValue);
	for (const [path, column] of Object.entries(spec.ids ?? {})) {
		if (data[path] === undefined || data[path] === null) continue;
		const id = idOf(data[path]);
		if (!id) throw new TypeError(`"${path}" must be an id`);
		out[column] = id;
	}
	return out;
};

/**
 * A record's slug: its words in lower case joined by dashes, then 7 random hex digits (what `mongoose-slug-updater`
 * made from `slugPaddingSize: 7`), so two records with the same words still get different slugs.
 */
export const slugOf = (...words: unknown[]): string =>
	`${words
		.map(word => String(word ?? "").toLowerCase())
		.join("-")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")}-${randomBytes(4).toString("hex").slice(0, 7)}`;

/** A decimal to bind as it is (the column rounds it to its own scale): finite numbers and numeric text only. */
export const decimalOf = (value: unknown): Prisma.Decimal => {
	const n = typeof value === "string" ? Number(value) : (value as number);
	if (
		(typeof value === "string" && value.trim() === "") ||
		typeof n !== "number" ||
		!Number.isFinite(n)
	)
		throw new TypeError("A value must be a finite number");
	return new Prisma.Decimal(n);
};

/** A `numeric` value as a number, exactly as stored (percentages keep their four places). */
export const exactNum = (value: unknown): number =>
	value === null || value === undefined ? 0 : Number(value);

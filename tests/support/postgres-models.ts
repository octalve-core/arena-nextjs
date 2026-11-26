/**
 * The Mongoose-shaped door to the core tables on PostgreSQL (ADR 0015, stage 3.4, the flip).
 *
 * The integration tests seed and check the database through `dataModel("user")` and the like, with the handful of
 * Mongoose calls they use (`create`, `findById`, `findOne`, `find`, `countDocuments`, `updateOne`, `findByIdAndUpdate`,
 * `deleteMany`, `deleteOne`, and `.lean()` / `.sort()` / `.populate()` on a query). When the application runs with
 * `DATA_STORE_CORE=postgres` the same calls must reach the PostgreSQL tables, so the suite runs UNCHANGED against the
 * new database. This is that door for the 15 core models. It is test support: nothing in `src` imports it.
 *
 * What it keeps from Mongoose: the field names the tests use (`user`, not `userId`), `_id`, a document that has
 * `toObject()`, a `.lean()` that is a bare object, ids that may be ObjectId objects. It does NOT validate or apply
 * defaults: the database's own defaults and constraints do that, which is the point (a seed the tables refuse is a
 * finding, not something to hide).
 */
import { randomBytes } from "node:crypto";
import { newId } from "@/server/lib/new-id";
import { getPrisma } from "@/server/lib/prisma";

interface Shape {
	/** the Prisma delegate */
	delegate: string;
	/** the field the test knows -> the field the table has */
	renames?: Record<string, string>;
	/** populate path -> the model it points at */
	populates?: Record<string, string>;
	/** money that is TEXT in the Mongoose model (the education prices) */
	textMoney?: boolean;
}

const SHAPES = {
	user: {
		delegate: "user",
		renames: {
			avatar: "avatarId",
			wallet: "walletId",
			organisation: "organisationId",
		},
		populates: { wallet: "wallet", avatar: "content" },
	},
	wallet: {
		delegate: "wallet",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	"wallet-history": {
		delegate: "walletHistory",
		renames: { user: "userId", transaction: "transactionId" },
		populates: { user: "user", transaction: "transaction" },
	},
	transaction: {
		delegate: "transaction",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	"pending-history": {
		delegate: "pendingHistory",
		renames: {
			user: "userId",
			wallet: "walletId",
			wallet2: "wallet2Id",
			transaction: "transactionId",
		},
		populates: { user: "user" },
	},
	notification: {
		delegate: "notification",
		renames: { user: "userId", id: "refId" },
		populates: { user: "user" },
	},
	"airtime-converter": {
		delegate: "airtimeConverter",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	"conversion-number": {
		delegate: "conversionNumber",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	"become-agent": {
		delegate: "becomeAgent",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	referral: {
		delegate: "referral",
		renames: { user: "userId", referee: "refereeId" },
		populates: { user: "user", referee: "user" },
	},
	bonus: {
		delegate: "bonus",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	"education-pin": {
		delegate: "educationPin",
		renames: { type: "typeId", boughtBy: "boughtById" },
		populates: { type: "educationPlan", boughtBy: "user" },
	},
	"education-plan": {
		delegate: "educationPlan",
		textMoney: true,
		renames: { image: "imageId" },
		populates: { image: "content" },
	},
	content: {
		delegate: "content",
		renames: { user: "userId", id: "assetId" },
		populates: { user: "user" },
	},
	webhook: {
		delegate: "webhook",
		renames: { user: "userId", transaction: "transactionId" },
		populates: { user: "user", transaction: "transaction" },
	},
	activity: {
		delegate: "activity",
		renames: { user: "userId", reference: "referenceId" },
		populates: { user: "user" },
	},
	apikey: {
		delegate: "apiKey",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	bank: {
		delegate: "bank",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	card: {
		delegate: "card",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	contact: { delegate: "contact" },
	"data-plan": { delegate: "dataPlan", textMoney: true },
	faq: { delegate: "faq" },
	"idempotency-key": {
		delegate: "idempotencyKey",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	"jwt-token": {
		delegate: "jwtToken",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	login: {
		delegate: "login",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	"manual-account": {
		delegate: "manualBank",
		renames: { user: "userId" },
		populates: { user: "user" },
	},
	settings: { delegate: "settings" },
	"setup-lock": { delegate: "setupLock" },
	"use-case": { delegate: "useCase" },
} satisfies Record<string, Shape>;

export type ModelName = keyof typeof SHAPES;

/** The names of the models, as the files in `src/server/models` were called. */
export const CORE_MODELS = Object.keys(SHAPES) as ModelName[];

type DataModel = {
	name: string;
	dbName: string | null;
	fields: { name: string; kind: string; type: string }[];
};

/** The schema as the generated client carries it (Prisma 7 has no `Prisma.dmmf`), by delegate name (`walletHistory`). */
const modelsByDelegate = () => {
	const models: Record<string, Omit<DataModel, "name">> = (getPrisma() as any)
		._runtimeDataModel.models;
	const out = new Map<string, DataModel>();
	for (const [name, model] of Object.entries(models))
		out.set(name[0].toLowerCase() + name.slice(1), { name, ...model });
	return out;
};

const isObjectId = (value: any): boolean =>
	value !== null &&
	typeof value === "object" &&
	(value._bsontype === "ObjectId" || value.constructor?.name === "ObjectId");

/** A value as the table stores it: an ObjectId becomes its 24-character text. */
const toDb = (value: any): any => {
	if (isObjectId(value)) return String(value);
	if (Array.isArray(value)) return value.map(toDb);
	return value;
};

const OPERATORS: Record<string, string> = {
	$ne: "not",
	$in: "in",
	$nin: "notIn",
	$gt: "gt",
	$gte: "gte",
	$lt: "lt",
	$lte: "lte",
};

type Doc = Record<string, any>;

/** The slug the Mongoose plugin made for a new record: its name in lower case, and seven characters of its own. */
const slugOf = (input: Doc) =>
	`${
		[input.lastName, input.firstName, input.wallet_id]
			.filter(Boolean)
			.join(" ")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "") || "record"
	}-${randomBytes(4).toString("hex").slice(0, 7)}`;

const make = (name: string) => {
	const shape = (SHAPES as Record<string, Shape>)[name];
	const fields = () => modelsByDelegate().get(shape.delegate)!.fields;
	const columns = () =>
		new Set(
			fields()
				.filter(f => f.kind !== "object")
				.map(f => f.name)
		);
	const decimals = () =>
		new Set(
			fields()
				.filter(f => f.type === "Decimal")
				.map(f => f.name)
		);
	const table = () => (getPrisma() as any)[shape.delegate];
	const toColumn = (key: string) =>
		key === "_id" ? "id" : (shape.renames?.[key] ?? key);
	const toField = (column: string) => {
		for (const [field, col] of Object.entries(shape.renames ?? {}))
			if (col === column) return field;
		return column;
	};

	/** A stored row as a document: the test's field names, money as numbers, `_id`, and `toObject()`. */
	const document = (row: Doc | null, lean = false) => {
		if (!row) return null;
		const money = decimals();
		const out: Doc = { _id: row.id };
		for (const [column, value] of Object.entries(row)) {
			// An unset field is absent, as in a Mongoose document.
			if (value === null || value === undefined) continue;
			if (column === "id" && !("id" in (shape.renames ?? {}))) {
				out.id = value;
				continue;
			}
			out[toField(column)] = !money.has(column)
				? value
				: shape.textMoney
					? String(Number(value))
					: Number(value);
		}
		if (lean) return out;
		Object.defineProperty(out, "toObject", {
			value: () => ({ ...out }),
			enumerable: false,
		});
		// What a response is made of: a person's password, token and BVN, and a wallet's PIN hash, never leave (ISS-0050).
		Object.defineProperty(out, "toJSON", {
			value: () => {
				const json = { ...out };
				if (name === "user")
					for (const secret of ["password", "token", "bvn"])
						delete json[secret];
				if (name === "wallet") json.wallet_pin = !!json.wallet_pin;
				if (name === "card") delete json.card_cvv;
				return json;
			},
			enumerable: false,
		});
		return out;
	};

	const where = (filter: Doc = {}) => {
		const out: Doc = {};
		for (const [key, raw] of Object.entries(filter)) {
			const column = toColumn(key);
			const value = toDb(raw);
			if (
				value &&
				typeof value === "object" &&
				!Array.isArray(value) &&
				!(value instanceof Date) &&
				Object.keys(value).every(k => k.startsWith("$"))
			) {
				out[column] = Object.fromEntries(
					Object.entries(value).map(([op, v]) => {
						if (!OPERATORS[op]) throw new Error(`Unsupported operator ${op}`);
						return [OPERATORS[op], toDb(v)];
					})
				);
			} else out[column] = value;
		}
		return out;
	};

	const data = (input: Doc) => {
		const known = columns();
		const out: Doc = {};
		for (const [key, raw] of Object.entries(input)) {
			if (key === "_id") continue;
			const column = toColumn(key);
			if (!known.has(column)) continue;
			const value = toDb(raw);
			out[column] =
				value === "" && decimals().has(column)
					? null
					: value === undefined
						? undefined
						: value;
		}
		return out;
	};

	const populate = async (doc: Doc | null, path: string) => {
		const target = shape.populates?.[path];
		if (!doc || !target || !doc[path]) return doc;
		const other = SHAPES[target];
		const row = await (getPrisma() as any)[other.delegate].findUnique({
			where: { id: String(doc[path]) },
		});
		const rebuilt = make(target).wrap(row);
		// A copy with the person in place; its JSON is the document's, with the person's own JSON (secrets hidden) in it.
		const copy: Doc = { ...doc, [path]: rebuilt };
		Object.defineProperty(copy, "toObject", {
			value: () => ({ ...copy }),
			enumerable: false,
		});
		Object.defineProperty(copy, "toJSON", {
			value: () => ({
				...(doc.toJSON?.() ?? doc),
				[path]: rebuilt?.toJSON?.() ?? rebuilt,
			}),
			enumerable: false,
		});
		return copy;
	};

	/** A query: awaiting it runs it; `.lean()`, `.sort()` and `.populate()` shape it first. */
	const query = (
		run: (opts: { lean: boolean; sort?: Doc }) => Promise<any>
	) => {
		const opts: { lean: boolean; sort?: Doc; populate: string[] } = {
			lean: false,
			populate: [],
		};
		const q: any = {
			lean: () => ((opts.lean = true), q),
			sort: (sort: Doc | string) => ((opts.sort = sort as any), q),
			select: () => q,
			limit: () => q,
			populate: (path: string) => (opts.populate.push(path), q),
			exec: () => q.then((v: any) => v),
			then: (ok: any, fail: any) =>
				run(opts)
					.then(async (found: any) => {
						if (!opts.populate.length) return found;
						const each = async (d: Doc | null) => {
							let current = d;
							for (const path of opts.populate)
								current = await populate(current, path);
							return current;
						};
						return Array.isArray(found)
							? Promise.all(found.map(each))
							: each(found);
					})
					.then(ok, fail),
			catch: (fail: any) => q.then(undefined, fail),
		};
		return q;
	};

	const orderOf = (given?: Doc | string) => {
		const sort: Doc | undefined =
			typeof given === "string"
				? Object.fromEntries(
						given
							.split(/\s+/)
							.filter(Boolean)
							.map(k => (k.startsWith("-") ? [k.slice(1), -1] : [k, 1]))
					)
				: given;
		return sort
			? [
					...Object.entries(sort).map(([key, dir]) => ({
						[toColumn(key)]: Number(dir) < 0 || dir === "desc" ? "desc" : "asc",
					})),
					{ id: "asc" },
				]
			: [{ createdAt: "asc" }, { id: "asc" }];
	};

	const insert = async (input: Doc) => {
		const row = await table().create({
			data: {
				id: input._id ? String(input._id) : newId(),
				...(columns().has("slug") && !input.slug
					? { slug: slugOf(input) }
					: {}),
				...data(input),
			},
		});
		return document(row);
	};

	const api = {
		wrap: (row: Doc | null) => document(row),
		init: async () => {},
		create: async (input: Doc | Doc[]) =>
			Array.isArray(input) ? Promise.all(input.map(insert)) : insert(input),
		findById: (id: unknown) =>
			query(async ({ lean }) =>
				id == null
					? null
					: document(
							await table().findUnique({ where: { id: String(id) } }),
							lean
						)
			),
		findOne: (filter: Doc = {}) =>
			query(async ({ lean, sort }) =>
				document(
					await table().findFirst({
						where: where(filter),
						orderBy: orderOf(sort),
					}),
					lean
				)
			),
		find: (filter: Doc = {}) =>
			query(async ({ lean, sort }) =>
				(
					await table().findMany({
						where: where(filter),
						orderBy: orderOf(sort),
					})
				).map((row: Doc) => document(row, lean))
			),
		countDocuments: (filter: Doc = {}) =>
			table().count({ where: where(filter) }),
		updateOne: async (filter: Doc, patch: Doc) => {
			const row = await table().findFirst({ where: where(filter) });
			if (!row) return { matchedCount: 0, modifiedCount: 0 };
			await table().update({
				where: { id: row.id },
				data: data(patch.$set ?? patch),
			});
			return { matchedCount: 1, modifiedCount: 1 };
		},
		findByIdAndUpdate: (id: unknown, patch: Doc) =>
			query(async ({ lean }) => {
				try {
					return document(
						await table().update({
							where: { id: String(id) },
							data: data(patch.$set ?? patch),
						}),
						lean
					);
				} catch (error: any) {
					if (error?.code === "P2025") return null;
					throw error;
				}
			}),
		updateMany: async (filter: Doc, patch: Doc) => {
			const out = await table().updateMany({
				where: where(filter),
				data: data(patch.$set ?? patch),
			});
			return { matchedCount: out.count, modifiedCount: out.count };
		},
		/** The raw collection, for the one thing a model refuses (ageing a record: `createdAt` is not writable). */
		collection: {
			updateOne: async (filter: Doc, patch: Doc) => {
				const row = await table().findFirst({ where: where(filter) });
				if (row)
					await table().update({
						where: { id: row.id },
						data: data(patch.$set ?? patch),
					});
			},
			updateMany: async (filter: Doc, patch: Doc) => {
				await table().updateMany({
					where: where(filter),
					data: data(patch.$set ?? patch),
				});
			},
		},
		deleteOne: async (filter: Doc) => {
			const row = await table().findFirst({ where: where(filter) });
			if (row) await table().delete({ where: { id: row.id } });
			return { deletedCount: row ? 1 : 0 };
		},
		/**
		 * Deletes the rows that match (all of them, for no filter): this table only, as a collection's `deleteMany` was.
		 * A test cleans up in any order, as it could when nothing checked references, so the references are not checked
		 * while it does (`session_replication_role` is local to this transaction, and the test database is the only one
		 * a test can reach).
		 */
		deleteMany: async (filter: Doc = {}) => {
			const count = await getPrisma().$transaction(async tx => {
				await tx.$executeRawUnsafe(
					"SET LOCAL session_replication_role = replica"
				);
				return (tx as any)[shape.delegate].deleteMany({ where: where(filter) });
			});
			return { deletedCount: count.count };
		},
	};
	return api;
};

const cache = new Map<string, ReturnType<typeof make>>();

/** The PostgreSQL stand-in for a core model's Mongoose model. */
export const postgresModel = (name: string) => {
	if (!SHAPES[name]) throw new Error(`"${name}" is not a core model`);
	if (!cache.has(name)) cache.set(name, make(name));
	return cache.get(name)!;
};

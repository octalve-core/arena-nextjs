import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	parsePrismaSchema,
	snakeCase,
	type PrismaField,
	type PrismaModel,
} from "../support/prisma-schema";

/**
 * ADR 0015, stage 2: the PostgreSQL schema (prisma/schema.prisma) says everything the Mongoose models say, until the
 * models are deleted in stage 6. A model that gains a field, an index or a reference without the schema (and a new
 * migration) fails here, in CI, with no database needed. Where the two intentionally differ, the difference is in a
 * table below with its reason: nothing is silently skipped.
 *
 * What is checked, for every one of the 29 models:
 *   - a table for it, and no table without a model;
 *   - a column for every Mongoose path, of the right type, nullability and default, and no column without a path;
 *   - every Number path is classified (money, percentage or count) and has the column type that class gets;
 *   - every unique index (single, compound, partial) and every other index, and the TTL index as `expires_at`;
 *   - every reference is a foreign key to the right table with an explicit ON DELETE and an index, and the ones that
 *     cannot be (polymorphic, arrays) are not;
 *   - ids are 24-character text without a database default, each with its format check in a migration.
 */

// ───────────────────────── the map: model file → Prisma model and table ─────────────────────────
const MODELS: Record<string, { model: string; table: string }> = {
	activity: { model: "Activity", table: "activities" },
	"airtime-converter": {
		model: "AirtimeConverter",
		table: "airtime_converters",
	},
	apikey: { model: "ApiKey", table: "api_keys" },
	bank: { model: "Bank", table: "banks" },
	"become-agent": { model: "BecomeAgent", table: "become_agents" },
	bonus: { model: "Bonus", table: "bonuses" },
	card: { model: "Card", table: "cards" },
	contact: { model: "Contact", table: "contacts" },
	content: { model: "Content", table: "contents" },
	"conversion-number": {
		model: "ConversionNumber",
		table: "conversion_numbers",
	},
	"data-plan": { model: "DataPlan", table: "data_plans" },
	"education-pin": { model: "EducationPin", table: "education_pins" },
	"education-plan": { model: "EducationPlan", table: "education_plans" },
	faq: { model: "Faq", table: "faqs" },
	"idempotency-key": { model: "IdempotencyKey", table: "idempotency_keys" },
	"jwt-token": { model: "JwtToken", table: "jwt_tokens" },
	login: { model: "Login", table: "logins" },
	"manual-account": { model: "ManualBank", table: "manual_banks" },
	notification: { model: "Notification", table: "notifications" },
	"pending-history": { model: "PendingHistory", table: "pending_histories" },
	referral: { model: "Referral", table: "referrals" },
	settings: { model: "Settings", table: "settings" },
	"setup-lock": { model: "SetupLock", table: "setup_locks" },
	transaction: { model: "Transaction", table: "transactions" },
	"use-case": { model: "UseCase", table: "use_cases" },
	user: { model: "User", table: "users" },
	"wallet-history": { model: "WalletHistory", table: "wallet_histories" },
	wallet: { model: "Wallet", table: "wallets" },
	webhook: { model: "Webhook", table: "webhooks" },
};

// The 15 core models moved to PostgreSQL and their Mongoose models are deleted (stage 3.4): their tables are checked
// by the PostgreSQL suite (tests/postgres), and here only for existing, with the id check. The other 14 are compared
// with their Mongoose models until stage 3.5 moves them too.
const MOVED = new Set([
	"airtime-converter",
	"become-agent",
	"bonus",
	"content",
	"conversion-number",
	"education-pin",
	"education-plan",
	"notification",
	"pending-history",
	"referral",
	"transaction",
	"user",
	"wallet-history",
	"wallet",
	"webhook",
]);
const COMPARED = Object.fromEntries(
	Object.entries(MODELS).filter(([file]) => !MOVED.has(file))
);

// ───────────────────────── Number paths: what each one is (docs/postgres-migration.md has the same table) ─────────────────────────
type NumberClass = "money" | "percentage" | "count";
const COMMISSIONS = [
	"mtnCommission",
	"gloCommission",
	"airtelCommission",
	"mobile9Commission",
	"mtnCardCommission",
	"gloCardCommission",
	"airtelCardCommission",
	"mobile9CardCommission",
	"cablesCommission",
	"electricityCommission",
	"educationCommission",
	"airtimeToCashCommission",
];
const NUMBERS: Record<string, NumberClass> = {
	"airtime-converter.amount": "money",
	"airtime-converter.returnAmount": "money",
	"bonus.amount": "money",
	"login.attempt": "count",
	"login.no_of_suspension": "count",
	"idempotency-key.responseStatus": "count", // an HTTP status
	"pending-history.amount": "money",
	"settings.minimumDeposit": "money",
	...Object.fromEntries(
		COMMISSIONS.map(p => [`settings.${p}`, "percentage" as const])
	),
	"transaction.amount": "money",
	"transaction.profit": "money",
	"transaction.prevBalance": "money",
	"transaction.balance": "money",
	"transaction.code": "count", // the provider's response code
	"use-case.airtimeMini": "money", // limits on an amount are amounts
	"use-case.airtimeMax": "money",
	"use-case.airtimeToCashMini": "money",
	"use-case.airtimeToCashMax": "money",
	"use-case.cardFundingMini": "money",
	"use-case.cardFundingMax": "money",
	"use-case.resellerUpgradeFee": "money",
	"use-case.topuserUpgradeFee": "money",
	"use-case.referralBonusValue": "money", // an amount, or a percentage when referralBonusFixed is "percentage"
	"use-case.referralBonusLimit": "count", // bonuses per referred person
	"use-case.referralCommission": "percentage",
	"wallet-history.prevBalance": "money",
	"wallet-history.balance": "money",
	"wallet-history.amount": "money",
	"wallet.bonus": "money",
	"wallet.referral": "money",
	"wallet.commission": "money",
	"wallet.available": "money",
	"wallet.test_bonus": "money",
	"wallet.test_referral": "money",
	"wallet.test_commission": "money",
	"wallet.test_available": "money",
	"webhook.attempt": "count",
	"webhook.code": "count", // the reseller's HTTP answer
};
const NUMBER_TYPE: Record<NumberClass, { name: string; args: string[] }> = {
	money: { name: "Decimal", args: ["14", "2"] },
	percentage: { name: "Decimal", args: ["7", "4"] },
	count: { name: "Int", args: [] },
};

/** Prices are `String` in Mongoose ("1500", "" for none) and money here: numeric(14,2), NULL for none. */
const STRING_MONEY = new Set([
	"data-plan.price",
	"data-plan.reseller_price",
	"data-plan.topuser_price",
	"education-plan.price",
	"education-plan.resellerPrice",
	"education-plan.topuserPrice",
]);

// ───────────────────────── intended differences ─────────────────────────
/** Mongoose paths with no column, and why. */
const MONGOOSE_ONLY: Record<string, string> = {
	__v: "Mongoose's version key (optimistic concurrency for array edits); PostgreSQL has row locks and transactions",
};
/** Columns with no Mongoose path, and why. */
const PRISMA_ONLY: Record<string, string> = {
	"idempotency-key.expires_at":
		"the TTL index (expireAfterSeconds on createdAt) as a column: PostgreSQL has no TTL; a cleanup deletes the stale",
};
/** A Mongoose path whose column is not snake_case(path), and why. */
const COLUMN: Record<string, string> = {
	"content.id": "asset_id", // a real Mongoose path called `id` (the file host's id); `id` is the primary key here
	"notification.id": "ref_id", // the same
	"jwt-token.user": "user_id", // a String of a user's id: a foreign key here, so named like the others
};
/** `required` is a function in Mongoose: the column is nullable and a check constraint holds the rule. */
const CONDITIONAL_REQUIRED: Record<string, string> = {
	"user.bvn":
		"users_bvn_required_unless_agent (migration 20261119010900_integrity_checks)",
};
/** Not a foreign key, and why. */
const NOT_A_FOREIGN_KEY: Record<string, string> = {
	"activity.reference":
		"polymorphic: `refPath: IdPath` names a DataPlan, a User, ...",
	"wallet-history.transaction":
		"polymorphic: `refPath: transPath` names a Transaction or a BecomeAgent",
};
/** A reference whose Mongoose declaration names no `ref` (`refPath` that is a model, not a path): it is a User. */
const FOREIGN_KEY_TO: Record<string, string> = {
	"login.user": "User",
	"bank.user": "User",
	"card.user": "User",
	"content.user": "User",
	"jwt-token.user": "User", // a String path
};
/** Mongoose model names that differ from the Prisma model names. */
const REF_MODEL: Record<string, string> = {
	History: "WalletHistory",
	Usecase: "UseCase",
};
/** Unique keys the schema has and Mongoose did not (each with its reason). */
const EXTRA_UNIQUES: Record<string, string> = {
	"jwt_tokens:user_id,channel":
		"one session token per person and channel: 'a newer login replaces it' becomes one upsert",
};
const ON_DELETE = new Set(["Cascade", "SetNull", "Restrict"]);
/** Money and its history are never deleted by a cascade. */
const MONEY_TABLES = [
	"wallets",
	"transactions",
	"wallet_histories",
	"pending_histories",
	"bonuses",
	"airtime_converters",
];

// ───────────────────────── loading both sides ─────────────────────────
const modelsDir = path.resolve(__dirname, "../../src/server/models");
const files = fs
	.readdirSync(modelsDir)
	.filter(f => f.endsWith(".model.ts"))
	.map(f => f.replace(/\.model\.ts$/, ""))
	.sort();
const prisma = parsePrismaSchema();
const migrationsDir = path.resolve(__dirname, "../../prisma/migrations");
const migrationSql = fs
	.readdirSync(migrationsDir)
	.filter(d => fs.statSync(path.join(migrationsDir, d)).isDirectory())
	.map(d =>
		fs.readFileSync(path.join(migrationsDir, d, "migration.sql"), "utf8")
	)
	.join("\n");

const load = async (file: string) => {
	const mod = await import(`../../src/server/models/${file}.model.ts`);
	return mod.default.schema as import("mongoose").Schema;
};
const field = (model: PrismaModel, column: string) =>
	model.fields.find(f => !f.relation && f.column === column);
const sameColumns = (a: string[], b: string[]) => a.join(",") === b.join(",");

describe("every Mongoose model has its table, and no table lacks a model", () => {
	it("the map lists exactly the model files", () => {
		expect(Object.keys(COMPARED).sort()).toEqual(files);
		expect(files).toHaveLength(14);
		expect(Object.keys(MODELS)).toHaveLength(29);
	});

	it("the schema has exactly those 29 models, under the names and tables the map says", () => {
		expect(Object.keys(prisma.models).sort()).toEqual(
			Object.values(MODELS)
				.map(m => m.model)
				.sort()
		);
		for (const { model, table } of Object.values(MODELS))
			expect(prisma.models[model].table, model).toBe(table);
	});

	it("every table is created by a migration, and has its id format check (except the setup lock, whose id is a name)", () => {
		for (const { table } of Object.values(MODELS)) {
			expect(migrationSql, `no migration creates ${table}`).toContain(
				`CREATE TABLE "${table}"`
			);
			if (table === "setup_locks") continue;
			expect(
				migrationSql,
				`${table} has no id format check: add \`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$')\` in its migration`
			).toContain(`"${table}_id_format" CHECK ("id" ~ '^[0-9a-f]{24}$')`);
		}
	});
});

describe.each(Object.entries(COMPARED))("%s", (file, { model: modelName }) => {
	const model = prisma.models[modelName];

	it("has a column of the right type, nullability and default for every Mongoose path, and no other column", async () => {
		const schema = await load(file);
		const problems: string[] = [];
		const expectedColumns = new Set<string>();

		for (const [pathName, type] of Object.entries<any>(schema.paths)) {
			const key = `${file}.${pathName}`;
			if (pathName in MONGOOSE_ONLY) continue;
			const instance: string = type.instance;
			const isList = instance === "Array";
			const element: string | undefined = type.$embeddedSchemaType?.instance;
			const isObjectId = instance === "ObjectID" || instance === "ObjectId";
			const column =
				pathName === "_id"
					? "id"
					: (COLUMN[key] ??
						(isObjectId ? `${snakeCase(pathName)}_id` : snakeCase(pathName)));
			expectedColumns.add(column);
			const f = field(model, column);
			if (!f) {
				problems.push(`${key}: no column "${column}" in ${modelName}`);
				continue;
			}
			const describe = (what: string) =>
				problems.push(`${key} (${column}): ${what}`);
			const native = f.native
				? `${f.native.name}(${f.native.args.join(",")})`
				: "";
			// `Int` has no @db attribute (it is plain integer), every other type here has one
			const nativeIs = (n: { name: string; args: string[] }) =>
				n.name === "Int"
					? f.native === null
					: f.native?.name === n.name && sameColumns(f.native.args, n.args);

			// type
			if (pathName === "_id") {
				if (f.type !== "String" || !nativeIs({ name: "VarChar", args: ["24"] }))
					describe(
						`the id must be String @db.VarChar(24), is ${f.type} ${native}`
					);
				if (!f.isId) describe("is not the primary key");
				if (f.default)
					describe("the id has a default: the application makes ids (newId)");
				continue;
			} else if (isList) {
				if (element !== "ObjectID" && element !== "ObjectId")
					describe(`an array of ${element} has no column type here`);
				else if (f.type !== "String" || !f.list)
					describe(
						`an array of ids must be String[], is ${f.type}${f.list ? "[]" : ""}`
					);
			} else if (STRING_MONEY.has(key)) {
				if (f.type !== "Decimal" || !nativeIs(NUMBER_TYPE.money))
					describe(`a price must be Decimal(14,2), is ${f.type} ${native}`);
			} else if (instance === "String" && type.options.enum) {
				const values = prisma.enums[f.type];
				if (!values)
					describe(`an enum path must be a Prisma enum, is ${f.type}`);
				else if (values.join() !== (type.options.enum as string[]).join())
					describe(
						`the enum values differ: ${values.join()} / ${(type.options.enum as string[]).join()}`
					);
			} else if (instance === "String" && key in FOREIGN_KEY_TO) {
				// a user's id kept as text in Mongoose, a foreign key here
				if (f.type !== "String" || !nativeIs({ name: "VarChar", args: ["24"] }))
					describe(
						`a reference must be String @db.VarChar(24), is ${f.type} ${native}`
					);
			} else if (instance === "String") {
				if (f.type !== "String" || f.native)
					describe(`a String must be plain text, is ${f.type} ${native}`);
			} else if (instance === "Number") {
				const kind = NUMBERS[key];
				if (!kind)
					describe(
						"a Number that is not classified: add it to NUMBERS (money, percentage or count) and to docs/postgres-migration.md"
					);
				else if (
					f.type !== NUMBER_TYPE[kind].name ||
					!nativeIs(NUMBER_TYPE[kind])
				)
					describe(
						`a ${kind} must be ${NUMBER_TYPE[kind].name}(${NUMBER_TYPE[kind].args.join(",")}), is ${f.type} ${native}`
					);
			} else if (instance === "Boolean") {
				if (f.type !== "Boolean")
					describe(`a Boolean must be Boolean, is ${f.type}`);
			} else if (instance === "Date") {
				if (
					f.type !== "DateTime" ||
					!nativeIs({ name: "Timestamptz", args: ["3"] })
				)
					describe(
						`a Date must be DateTime @db.Timestamptz(3), is ${f.type} ${native}`
					);
			} else if (instance === "Mixed") {
				if (f.type !== "Json")
					describe(`an Object/Mixed must be Json, is ${f.type}`);
			} else if (isObjectId) {
				if (f.type !== "String" || !nativeIs({ name: "VarChar", args: ["24"] }))
					describe(
						`a reference must be String @db.VarChar(24), is ${f.type} ${native}`
					);
			} else
				describe(
					`${instance} has no column type here: decide one and teach this test`
				);

			// nullability and default
			const requiredFn = typeof type.options.required === "function";
			const hasDefault = type.options.default !== undefined;
			const defaultsToNull = type.options.default === null;
			const isTimestamp = pathName === "createdAt" || pathName === "updatedAt";
			if (key in CONDITIONAL_REQUIRED) {
				if (!f.optional)
					describe(
						"a conditionally required path must be nullable (its rule is a check constraint)"
					);
			} else if (isList) {
				if (f.optional || f.default !== "[]")
					describe("an array must be NOT NULL DEFAULT []");
			} else if (isTimestamp) {
				if (f.optional || f.default !== "now()")
					describe("must be NOT NULL DEFAULT now()");
			} else if (type.isRequired && !requiredFn && !hasDefault) {
				if (f.optional) describe("is required in Mongoose but nullable here");
			} else if (!type.isRequired && (!hasDefault || defaultsToNull)) {
				if (!f.optional)
					describe("is optional in Mongoose (no default) but NOT NULL here");
			}
			if (hasDefault && !defaultsToNull && !isList && !STRING_MONEY.has(key)) {
				const d = type.options.default;
				let want: string | null = null;
				if (typeof d === "string") want = JSON.stringify(d);
				else if (typeof d === "boolean") want = String(d);
				else if (typeof d === "number")
					want = instance === "Date" ? "now()" : String(d);
				else if (d === Date.now) want = "now()";
				if (want === null)
					describe(`default ${String(d)} is not one this test understands`);
				else if (f.optional)
					describe(`has the default ${want} in Mongoose but is nullable here`);
				else if (
					f.default !== want &&
					!(f.type in prisma.enums && f.default === d)
				)
					describe(`default is ${f.default}, Mongoose's is ${want}`);
			}
		}
		for (const f of model.fields) {
			if (f.relation) continue;
			if (!expectedColumns.has(f.column) && !PRISMA_ONLY[`${file}.${f.column}`])
				problems.push(
					`${modelName}.${f.name} (column ${f.column}) has no Mongoose path: remove it, or explain it in PRISMA_ONLY`
				);
		}
		expect(problems).toEqual([]);
	});

	it("has the unique keys and the indexes the Mongoose model has", async () => {
		const schema = await load(file);
		const problems: string[] = [];
		const columnFor = (pathName: string) => {
			const t: any = schema.path(pathName);
			const isObjectId =
				t?.instance === "ObjectID" || t?.instance === "ObjectId";
			return pathName === "_id"
				? "id"
				: (COLUMN[`${file}.${pathName}`] ??
						(isObjectId ? `${snakeCase(pathName)}_id` : snakeCase(pathName)));
		};
		const wantedUnique: string[][] = [["id"]];
		const wantedIndex: string[][] = [];
		for (const [keys, options] of schema.indexes() as unknown as [
			Record<string, number>,
			any,
		][]) {
			const columns = Object.keys(keys).map(columnFor);
			if (options.expireAfterSeconds !== undefined) {
				const stale = field(model, "expires_at");
				if (!stale || stale.type !== "DateTime")
					problems.push("a TTL index needs an expires_at column");
				if (!model.indexes.some(i => sameColumns(i.columns, ["expires_at"])))
					problems.push(
						"a TTL index needs an index on expires_at (the cleanup's scan)"
					);
				continue;
			}
			(options.unique ? wantedUnique : wantedIndex).push(columns);
		}
		for (const columns of wantedUnique)
			if (!model.uniques.some(u => sameColumns(u, columns)))
				problems.push(`no unique key on (${columns.join(", ")})`);
		for (const columns of wantedIndex)
			if (
				![...model.uniques, ...model.indexes.map(i => i.columns)].some(c =>
					sameColumns(c.slice(0, columns.length), columns)
				)
			)
				problems.push(`no index on (${columns.join(", ")})`);
		for (const unique of model.uniques) {
			const known =
				wantedUnique.some(w => sameColumns(w, unique)) ||
				`${model.table}:${unique.join(",")}` in EXTRA_UNIQUES;
			if (!known)
				problems.push(
					`a unique key on (${unique.join(", ")}) that Mongoose does not have: explain it in EXTRA_UNIQUES`
				);
		}
		expect(problems).toEqual([]);
	});

	it("has a foreign key (with an explicit ON DELETE and an index) for every reference, and for nothing else", async () => {
		const schema = await load(file);
		const problems: string[] = [];
		const wantedColumns = new Set<string>();
		for (const [pathName, type] of Object.entries<any>(schema.paths)) {
			const key = `${file}.${pathName}`;
			const isObjectId =
				type.instance === "ObjectID" || type.instance === "ObjectId";
			if (!isObjectId && !(key in FOREIGN_KEY_TO)) continue;
			if (pathName === "_id") continue;
			if (key in NOT_A_FOREIGN_KEY) continue;
			const target =
				FOREIGN_KEY_TO[key] ?? REF_MODEL[type.options.ref] ?? type.options.ref;
			if (!target) {
				problems.push(
					`${key} is an ObjectId with no \`ref\`: say what it is in FOREIGN_KEY_TO or NOT_A_FOREIGN_KEY`
				);
				continue;
			}
			const column = COLUMN[key] ?? `${snakeCase(pathName)}_id`;
			wantedColumns.add(column);
			const scalar = field(model, column);
			const relation = model.fields.find(
				f => f.relation && scalar && f.relation.fields.includes(scalar.name)
			);
			if (!relation) {
				problems.push(`${key}: no foreign key on ${column}`);
				continue;
			}
			if (relation.type !== target)
				problems.push(
					`${key}: points at ${relation.type}, Mongoose says ${target}`
				);
			if (!sameColumns(relation.relation!.references, ["id"]))
				problems.push(`${key}: must reference id`);
			if (
				!relation.relation!.onDelete ||
				!ON_DELETE.has(relation.relation!.onDelete)
			)
				problems.push(
					`${key}: say what deleting the target does (onDelete: Cascade, SetNull or Restrict)`
				);
			if (
				MONEY_TABLES.includes(model.table) &&
				relation.relation!.onDelete === "Cascade"
			)
				problems.push(
					`${key}: money and its history are never deleted by a cascade`
				);
			const indexed = [
				...model.uniques,
				...model.indexes.map(i => i.columns),
			].some(c => c[0] === column);
			if (!indexed)
				problems.push(
					`${key}: the foreign key column ${column} has no index (PostgreSQL does not make one; ON DELETE scans without it)`
				);
		}
		// nothing that is not a Mongoose reference is a foreign key, and a polymorphic or array reference is not one
		for (const f of model.fields) {
			if (!f.relation || f.relation.fields.length === 0) continue;
			for (const scalarName of f.relation.fields) {
				const scalar = model.fields.find(x => x.name === scalarName)!;
				if (!wantedColumns.has(scalar.column))
					problems.push(
						`${modelName}.${f.name}: a foreign key on ${scalar.column} that no Mongoose reference asks for`
					);
			}
		}
		for (const [pathName, type] of Object.entries<any>(schema.paths))
			if (
				type.instance === "Array" &&
				model.fields.some(f => f.relation?.fields.includes(snakeCase(pathName)))
			)
				problems.push(`${pathName}: an array of ids cannot be a foreign key`);
		expect(problems).toEqual([]);
	});

	it("has a created_at and an updated_at wherever Mongoose has timestamps", async () => {
		const schema = await load(file);
		const timestamps = !!(schema as any).options.timestamps;
		expect(!!field(model, "created_at")).toBe(
			timestamps || !!schema.path("createdAt")
		);
		expect(!!field(model, "updated_at")).toBe(timestamps);
	});
});

describe("the conventions the schema states at its top", () => {
	const all = Object.values(prisma.models);

	it("every primary key is `id String @id @db.VarChar(24)` with no default", () => {
		for (const model of all) {
			const id = model.fields.find(f => f.name === "id")!;
			expect(id.isId, model.name).toBe(true);
			expect(id.type).toBe("String");
			expect(id.native).toEqual({ name: "VarChar", args: ["24"] });
			expect(id.default, `${model.name}.id must have no default`).toBeNull();
		}
	});

	it("every foreign key column has the same type as the id it points at", () => {
		for (const model of all)
			for (const f of model.fields)
				for (const scalarName of f.relation?.fields ?? []) {
					const scalar = model.fields.find(x => x.name === scalarName)!;
					expect(scalar.type, `${model.name}.${scalarName}`).toBe("String");
					expect(scalar.native).toEqual({ name: "VarChar", args: ["24"] });
				}
	});

	it("every foreign key says what deleting the target does, and is never a surprise: only Cascade, SetNull and Restrict are used", () => {
		for (const model of all)
			for (const f of model.fields)
				if (f.relation && f.relation.fields.length > 0) {
					expect(
						ON_DELETE.has(f.relation.onDelete ?? ""),
						`${model.name}.${f.name}`
					).toBe(true);
					// SetNull needs a nullable column; Cascade and Restrict may have either
					if (f.relation.onDelete === "SetNull")
						expect(f.optional, `${model.name}.${f.name}`).toBe(true);
				}
	});

	it("no column is a Prisma `@default(uuid())`, `cuid()` or `autoincrement()`: the application makes ids", () => {
		for (const model of all)
			for (const f of model.fields)
				expect(f.default ?? "", `${model.name}.${f.name}`).not.toMatch(
					/uuid|cuid|autoincrement|nanoid/
				);
	});

	it("every column name is snake_case", () => {
		for (const model of all)
			for (const f of model.fields)
				if (!f.relation)
					expect(f.column, `${model.name}.${f.name}`).toMatch(
						/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/
					);
	});
});

describe("this test notices a drift (it is not vacuous)", () => {
	it("the schema reader sees what the schema says", () => {
		const user = prisma.models.User;
		expect(user.table).toBe("users");
		expect(field(user, "first_name")?.name).toBe("firstName");
		expect(field(prisma.models.Wallet, "available")?.native).toEqual({
			name: "Decimal",
			args: ["14", "2"],
		});
		expect(prisma.models.Wallet.uniques).toContainEqual(["user_id"]);
		expect(prisma.models.IdempotencyKey.uniques).toContainEqual([
			"user_id",
			"key",
			"scope",
		]);
		expect(prisma.models.PendingHistory.uniques).toContainEqual([
			"funding_key",
		]);
		expect(prisma.models.Notification.indexes).toContainEqual({
			columns: ["recipients"],
			type: "Gin",
		});
		expect(prisma.enums.IdempotencyStatus).toEqual([
			"in_progress",
			"completed",
			"failed",
		]);
		const relation = user.fields.find(f => f.name === "wallet")!.relation!;
		expect(relation).toMatchObject({
			fields: ["walletId"],
			references: ["id"],
			onDelete: "SetNull",
		});
	});

	it("a schema that forgot a column, a type, a unique key or a foreign key would be reported", () => {
		const text = fs.readFileSync(
			path.resolve(__dirname, "../../prisma/schema.prisma"),
			"utf8"
		);
		const without = (needle: string | RegExp) => {
			const found =
				typeof needle === "string" ? text.includes(needle) : needle.test(text);
			expect(found, `the schema has no ${String(needle)}`).toBe(true);
			return parsePrismaSchema(text.replace(needle, ""));
		};
		// a dropped column
		expect(field(without(/^ {2}bio .*$/m).models.User, "bio")).toBeUndefined();
		// a dropped unique key
		expect(
			without("@@unique([userId, key, scope])").models.IdempotencyKey.uniques
		).not.toContainEqual(["user_id", "key", "scope"]);
		// a dropped onDelete
		const noDelete = without(/, onDelete: Restrict/);
		expect(
			noDelete.models.Wallet.fields.find(f => f.name === "user")!.relation!
				.onDelete
		).toBeNull();
		// a money column that became text
		const asText = parsePrismaSchema(
			text.replace(
				/available\s+Decimal\s+@default\(0\) @db\.Decimal\(14, 2\)/,
				"available String"
			)
		);
		expect(field(asText.models.Wallet, "available")!.type).toBe("String");
	});
});

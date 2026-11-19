// A reader for prisma/schema.prisma, only as much of the language as the schema uses, so the parity test can ask
// "which columns does this model have, of what type, with which keys" without a database and without generating the
// client. (`Prisma.dmmf` would do the same but needs the generated client; this runs on a bare checkout.)
import fs from "node:fs";
import path from "node:path";

export interface PrismaField {
	name: string;
	/** `String`, `Decimal`, `Json`, the name of an enum, or the name of another model (a relation) */
	type: string;
	optional: boolean;
	list: boolean;
	/** the column: `@map("...")`, else the field's own name. Meaningless for a relation (it has no column) */
	column: string;
	/** `@db.Decimal(14, 2)` is `{ name: "Decimal", args: ["14", "2"] }` */
	native: { name: string; args: string[] } | null;
	/** the text inside `@default(...)`, or null */
	default: string | null;
	isId: boolean;
	isUnique: boolean;
	/** a relation field: its type is a model. `fields`, `references` and `onDelete` are what its @relation says */
	relation: null | {
		name: string | null;
		fields: string[];
		references: string[];
		onDelete: string | null;
	};
}

export interface PrismaModel {
	name: string;
	table: string;
	fields: PrismaField[];
	/** column sets that are unique: a `@unique`, an `@id` or an `@@unique` */
	uniques: string[][];
	/** column sets that are indexed (not unique), with the index type when it says one */
	indexes: { columns: string[]; type: string | null }[];
}

export interface PrismaSchema {
	models: Record<string, PrismaModel>;
	enums: Record<string, string[]>;
}

const words = (text: string) =>
	text
		.split(",")
		.map(w => w.trim())
		.filter(Boolean);

export function parsePrismaSchema(
	text = fs.readFileSync(
		path.resolve(__dirname, "../../prisma/schema.prisma"),
		"utf8"
	)
): PrismaSchema {
	const source = text
		.split("\n")
		.map(line => line.replace(/\/\/.*$/, "").trimEnd())
		.join("\n");
	const enums: Record<string, string[]> = {};
	const blocks: { name: string; body: string[] }[] = [];
	for (const match of source.matchAll(
		/^(model|enum)\s+(\w+)\s*\{([\s\S]*?)^\}/gm
	)) {
		const body = match[3]
			.split("\n")
			.map(line => line.trim())
			.filter(Boolean);
		if (match[1] === "enum")
			enums[match[2]] = body.filter(line => !line.startsWith("@@"));
		else blocks.push({ name: match[2], body });
	}
	const modelNames = new Set(blocks.map(b => b.name));
	const models: Record<string, PrismaModel> = {};

	for (const { name, body } of blocks) {
		const model: PrismaModel = {
			name,
			table: name,
			fields: [],
			uniques: [],
			indexes: [],
		};
		const blockAttributes: string[] = [];
		for (const line of body) {
			if (line.startsWith("@@")) {
				blockAttributes.push(line);
				continue;
			}
			const field = /^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/.exec(line);
			if (!field)
				throw new Error(`prisma schema: cannot read "${line}" in ${name}`);
			const [, fieldName, type, list, optional, rest] = field;
			const map = /@map\("([^"]+)"\)/.exec(rest);
			const native = /@db\.(\w+)(?:\(([^)]*)\))?/.exec(rest);
			const dflt = /@default\((.*?)\)(?=\s+@|\s*$)/.exec(rest);
			const relation = /@relation\((.*)\)/.exec(rest);
			let parsedRelation: PrismaField["relation"] = null;
			if (modelNames.has(type)) {
				const args = relation?.[1] ?? "";
				const listOf = (key: string) => {
					const m = new RegExp(`${key}:\\s*\\[([^\\]]*)\\]`).exec(args);
					return m ? words(m[1]) : [];
				};
				parsedRelation = {
					name:
						/^\s*"([^"]+)"/.exec(args)?.[1] ??
						/name:\s*"([^"]+)"/.exec(args)?.[1] ??
						null,
					fields: listOf("fields"),
					references: listOf("references"),
					onDelete: /onDelete:\s*(\w+)/.exec(args)?.[1] ?? null,
				};
			}
			model.fields.push({
				name: fieldName,
				type,
				optional: !!optional,
				list: !!list,
				column: map ? map[1] : fieldName,
				native: native
					? { name: native[1], args: native[2] ? words(native[2]) : [] }
					: null,
				default: dflt ? dflt[1] : null,
				isId: /@id\b/.test(rest),
				isUnique: /@unique\b/.test(rest),
				relation: parsedRelation,
			});
		}
		const columnOf = (fieldName: string) => {
			const f = model.fields.find(x => x.name === fieldName);
			if (!f)
				throw new Error(`prisma schema: ${name} has no field ${fieldName}`);
			return f.column;
		};
		for (const f of model.fields) {
			if (f.relation) continue;
			if (f.isId || f.isUnique) model.uniques.push([f.column]);
		}
		for (const attribute of blockAttributes) {
			const map = /^@@map\("([^"]+)"\)/.exec(attribute);
			if (map) model.table = map[1];
			const list = /^@@(unique|index|id)\(\[([^\]]*)\]/.exec(attribute);
			if (list) {
				const columns = words(list[2]).map(w =>
					columnOf(w.replace(/\(.*\)/, ""))
				);
				if (list[1] === "index")
					model.indexes.push({
						columns,
						type: /type:\s*(\w+)/.exec(attribute)?.[1] ?? null,
					});
				else model.uniques.push(columns);
			}
		}
		models[name] = model;
	}
	return { models, enums };
}

/** `firstName` is `first_name`, `mobile9CG` is `mobile9_cg`, `IdPath` is `id_path`, `item_id` stays. */
export const snakeCase = (name: string) =>
	name
		.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
		.toLowerCase();

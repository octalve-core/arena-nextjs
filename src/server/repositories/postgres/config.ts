import { newId } from "../../lib/new-id";
import { getPrisma, Prisma } from "../../lib/prisma";
import { idOf } from "../ids";
import { exec } from "./exec";
import { decimalOf, exactNum, plain } from "./values";
import type { ConfigRepository } from "../config.repository";

/**
 * The agent's settings and use case: one row each, many scalar columns. Their Prisma fields are named as the
 * Mongoose paths were (`mtnCommission`, `fundWalletPaystack`), so one rule serves both: what a column is (a decimal,
 * a whole number, text) says how a value is cast on the way in and out.
 */
type Kind = "Decimal" | "Int" | "String";
const kinds = (model: "Settings" | "UseCase") =>
	new Map(
		(
			(getPrisma() as any)._runtimeDataModel.models[model].fields as {
				name: string;
				kind: string;
				type: string;
			}[]
		)
			.filter(
				f =>
					f.kind === "scalar" &&
					!["id", "createdAt", "updatedAt"].includes(f.name)
			)
			.map(f => [f.name, f.type as Kind])
	);

const cache = new Map<string, Map<string, Kind>>();
const fieldsOf = (model: "Settings" | "UseCase") => {
	let found = cache.get(model);
	if (!found) cache.set(model, (found = kinds(model)));
	return found;
};

const cast = (name: string, kind: Kind, value: unknown) => {
	if (kind === "Decimal") return decimalOf(value);
	if (kind === "Int") {
		const n = typeof value === "string" ? Number(value) : (value as number);
		if (!Number.isInteger(n))
			throw new TypeError(`"${name}" must be a whole number`);
		return n;
	}
	if (typeof value === "object" && value !== null)
		throw new TypeError(`"${name}" must be text`);
	return String(value);
};

/** The columns a write sets: the fields the model has, cast; anything else is dropped, as the strict schema did. */
const columns = (model: "Settings" | "UseCase", data: Record<string, any>) => {
	const out: Record<string, any> = {};
	for (const [name, kind] of fieldsOf(model)) {
		const value = data?.[name];
		if (value === undefined || value === null) continue;
		out[name] = cast(name, kind, value);
	}
	return out;
};

const record = (row: any) => {
	if (!row) return null;
	const { id, ...rest } = row;
	const fields: Record<string, any> = { _id: id };
	for (const [key, value] of Object.entries(rest))
		fields[key] = Prisma.Decimal.isDecimal(value) ? exactNum(value) : value;
	return plain(fields);
};

const missing = (error: any) => {
	if (error?.code === "P2025") return null;
	throw error;
};
const first = <T>(rows: T[]) => rows[0];
const ORDER = [{ createdAt: "asc" as const }, { id: "asc" as const }];

export const postgresConfigRepository: ConfigRepository = {
	useCase: async () =>
		record(first(await exec().useCase.findMany({ orderBy: ORDER, take: 1 }))),
	useCaseOrCreate: async () =>
		record(
			first(await exec().useCase.findMany({ orderBy: ORDER, take: 1 })) ??
				(await exec().useCase.create({ data: { id: newId() } }))
		)!,
	useCases: async () =>
		(await exec().useCase.findMany({ orderBy: ORDER })).map(row =>
			record(row)!
		),
	settings: async () =>
		record(first(await exec().settings.findMany({ orderBy: ORDER, take: 1 }))),
	settingsList: async () =>
		(await exec().settings.findMany({ orderBy: ORDER })).map(row =>
			record(row)!
		),
	createSettings: async data =>
		record(
			await exec().settings.create({
				data: { id: newId(), ...columns("Settings", data as any) } as any,
			})
		)!,
	updateSettings: async (id, patch) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().settings.update({
					where: { id: key },
					data: columns("Settings", patch as any),
				})
			);
		} catch (error) {
			return missing(error);
		}
	},
	findSettings: async id => {
		const key = idOf(id);
		return key
			? record(await exec().settings.findUnique({ where: { id: key } }))
			: null;
	},
	createUseCase: async data =>
		record(
			await exec().useCase.create({
				data: { id: newId(), ...columns("UseCase", data as any) } as any,
			})
		)!,
	updateUseCase: async (id, patch) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().useCase.update({
					where: { id: key },
					data: columns("UseCase", patch as any),
				})
			);
		} catch (error) {
			return missing(error);
		}
	},
	findUseCase: async id => {
		const key = idOf(id);
		return key
			? record(await exec().useCase.findUnique({ where: { id: key } }))
			: null;
	},
};

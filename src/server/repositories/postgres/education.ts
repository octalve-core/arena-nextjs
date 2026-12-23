import { Prisma } from "../../lib/prisma";
import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { plain, recordOf, writeColumns } from "./values";
import type { EducationRepository } from "../education.repository";

/**
 * The education repository on PostgreSQL (ADR 0015, stage 3): plans (what the agent sells, with a picture) and the
 * stock of PINs behind them. Prices were text in MongoDB ("500") and are exact numbers here; they are answered as
 * text again, and an unset reseller or top-user price as "", so nothing above the repository changes.
 */

const IMAGE = {
	select: { id: true, url: true, type: true, format: true, name: true },
};

const price = (value: unknown): string =>
	value === null || value === undefined ? "" : String(value);

/** A plan as the code above saw it: prices as text, the picture shown (url, type, format, name). */
const planRecord = (row: any, only?: readonly string[]) => {
	if (!row) return null;
	const all: Record<string, any> = {
		_id: row.id,
		type: row.type,
		price: price(row.price),
		resellerPrice: price(row.resellerPrice),
		topuserPrice: price(row.topuserPrice),
		domain: row.domain,
		enabler: row.enabler,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
	if (row.image)
		all.image = {
			_id: row.image.id,
			url: row.image.url,
			type: row.image.type,
			format: row.image.format,
			name: row.image.name,
		};
	if (!only) return plain(all);
	const kept: Record<string, any> = { _id: row.id };
	for (const key of only) if (key in all) kept[key] = all[key];
	return plain(kept);
};

const pinRecord = (row: any) =>
	recordOf(row, { typeId: "type", boughtById: "boughtBy" });

/** A price must be a number (it is stored as one); an unset optional price is "" in, NULL stored. */
const amount = (value: unknown, key: string, optional: boolean) => {
	if (value === undefined) return undefined;
	if (optional && (value === "" || value === null)) return null;
	const n =
		typeof value === "string" ? Number(value.trim()) : (value as number);
	if (
		typeof n !== "number" ||
		!Number.isFinite(n) ||
		(typeof value === "string" && value.trim() === "")
	)
		throw new TypeError(`"${key}" must be a number`);
	return new Prisma.Decimal(n).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
};

const PLAN_WRITES = {
	text: ["type", "domain", "enabler"],
	ids: { image: "imageId" },
} as const;

const planColumns = (data: Record<string, any>) => {
	const out = writeColumns(data, PLAN_WRITES);
	for (const [key, optional] of [
		["price", false],
		["resellerPrice", true],
		["topuserPrice", true],
	] as const) {
		const value = amount(data[key], key, optional);
		if (value !== undefined) out[key] = value;
	}
	return out;
};

const TRIMMED = ["topuserPrice", "type", "price", "resellerPrice", "image"];

export const postgresEducationRepository: EducationRepository = {
	findPlan: async (id, domain) => {
		const key = idOf(id);
		return key
			? planRecord(
					await exec().educationPlan.findFirst({
						where: { id: key, domain },
						include: { image: IMAGE },
					})
				)
			: null;
	},
	listPlans: async trimmed =>
		(
			await exec().educationPlan.findMany({
				orderBy: [{ createdAt: "desc" }, { id: "desc" }],
				include: { image: IMAGE },
			})
		).map(row => planRecord(row, trimmed ? TRIMMED : undefined)),
	findPlanById: async id => {
		const key = idOf(id);
		return key
			? planRecord(
					await exec().educationPlan.findUnique({
						where: { id: key },
						include: { image: IMAGE },
					})
				)
			: null;
	},
	findPlanByType: async type =>
		typeof type === "string"
			? planRecord(
					await exec().educationPlan.findFirst({
						where: { type },
						orderBy: { createdAt: "asc" },
						include: { image: IMAGE },
					})
				)
			: null,
	createPlan: async data =>
		planRecord(
			await exec().educationPlan.create({
				data: { id: newId(), ...planColumns(data as any) } as any,
				include: { image: IMAGE },
			})
		),
	updatePlan: async (id, patch) => {
		const key = idOf(id);
		if (!key) return null;
		const set = planColumns(patch as any);
		try {
			return planRecord(
				await exec().educationPlan.update({
					where: { id: key },
					data: set,
					include: { image: IMAGE },
				})
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	removePlan: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return planRecord(
				await exec().educationPlan.delete({
					where: { id: key },
					include: { image: IMAGE },
				})
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	findUnsoldPins: async (planId, domain) => {
		const key = idOf(planId);
		if (!key) return [];
		return (
			await exec().educationPin.findMany({
				where: { typeId: key, isBought: false, domain },
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
			})
		).map(pinRecord);
	},
	/** Marks these PINs as given, only the ones still unsold, in one statement; answers how many it got. */
	markSold: async (pinIds, userId) => {
		const who = idOf(userId);
		const keys = (Array.isArray(pinIds) ? pinIds : [])
			.map(idOf)
			.filter((k): k is string => !!k);
		if (!who || !keys.length) return 0;
		return (
			await exec().educationPin.updateMany({
				where: { id: { in: keys }, isBought: false },
				data: { isBought: true, boughtById: who },
			})
		).count;
	},
};

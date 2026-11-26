import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { decimalOf, exactNum, plain } from "./values";
import type { DataPlanRepository } from "../data-plan.repository";

/**
 * A plan's prices are text in the API ("1500", and "" for a price of that kind the agent has not set), as they were
 * when they were stored as text; in the table they are numbers (NULL for "not set").
 */
const priceText = (value: unknown) =>
	value === null || value === undefined ? "" : String(exactNum(value));

const record = (row: any) => {
	if (!row) return null;
	return plain({
		_id: row.id,
		planId: row.planId,
		price: priceText(row.price),
		reseller_price: priceText(row.reseller_price),
		topuser_price: priceText(row.topuser_price),
		network: row.network,
		domain: row.domain,
		enabler: row.enabler,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	});
};

/** A price as the column takes it: "" and nothing at all are "not set". */
const optionalPrice = (value: unknown) =>
	value === undefined || value === null || String(value).trim() === ""
		? null
		: decimalOf(value);

const text = (name: string, value: unknown) => {
	if (typeof value === "object" && value !== null)
		throw new TypeError(`"${name}" must be text`);
	return String(value).trim();
};

const columns = (data: Record<string, any>) => {
	const out: Record<string, any> = {};
	if (data.planId !== undefined) out.planId = text("planId", data.planId);
	if (data.network !== undefined) out.network = text("network", data.network);
	if (data.domain !== undefined) out.domain = text("domain", data.domain);
	if (data.enabler !== undefined) out.enabler = text("enabler", data.enabler);
	if (data.price !== undefined) out.price = decimalOf(data.price);
	if (data.reseller_price !== undefined)
		out.reseller_price = optionalPrice(data.reseller_price);
	if (data.topuser_price !== undefined)
		out.topuser_price = optionalPrice(data.topuser_price);
	return out;
};

export const postgresDataPlanRepository: DataPlanRepository = {
	findByNetworkAndPlan: async (network, planId) =>
		(typeof network === "string" || typeof network === "number") &&
		(typeof planId === "string" || typeof planId === "number")
			? record(
					await exec().dataPlan.findFirst({
						where: { network: String(network), planId: String(planId) },
						orderBy: { createdAt: "asc" },
					})
				)
			: null,
	listFor: async forAgent =>
		(
			await exec().dataPlan.findMany({
				where: forAgent ? {} : { enabler: "enable" },
				orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			})
		).map(row => record(row)!),
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().dataPlan.findUnique({ where: { id: key } }))
			: null;
	},
	create: async data =>
		record(
			await exec().dataPlan.create({
				data: { id: newId(), ...columns(data as any) } as any,
			})
		)!,
	update: async (id, patch) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().dataPlan.update({
					where: { id: key },
					data: columns(patch as any),
				})
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(await exec().dataPlan.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
};

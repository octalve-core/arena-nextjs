import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { plain, recordOf, writeColumns } from "./values";
import type { ConversionNumberRepository } from "../conversion-number.repository";

/** The numbers (and payout percentages) customers send airtime to, one per network. */
const record = (row: any) => recordOf(row, { userId: "user" });

const WRITES = {
	text: ["telephone", "percentage", "network", "domain"],
	trim: ["telephone", "percentage", "network"],
	ids: { user: "userId" },
} as const;

const update = async (id: unknown, patch: Record<string, any>) => {
	const key = idOf(id);
	if (!key) return null;
	const set = writeColumns(patch, WRITES);
	try {
		return record(
			await exec().conversionNumber.update({ where: { id: key }, data: set })
		);
	} catch (error: any) {
		if (error?.code === "P2025") return null;
		throw error;
	}
};

export const postgresConversionNumberRepository: ConversionNumberRepository = {
	findByNetwork: async network =>
		typeof network === "string"
			? record(
					await exec().conversionNumber.findUnique({
						where: { network: network.toUpperCase() },
					})
				)
			: null,
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().conversionNumber.findUnique({ where: { id: key } }))
			: null;
	},
	/** A new number, not saved yet: it has its id already, so the caller can clean up after a failure that follows the save. */
	build: data => plain({ _id: newId(), domain: "live", ...(data as any) }),
	save: async (doc: any) => {
		const set = writeColumns(doc, WRITES);
		const saved = record(
			await exec().conversionNumber.create({
				data: { id: String(doc._id), ...set } as any,
			})
		)!;
		Object.assign(doc, saved.toObject());
		return doc;
	},
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().conversionNumber.delete({ where: { id: key } })
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	update,
	/** Every number, without who added it. */
	listPublic: async () =>
		(
			await exec().conversionNumber.findMany({
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
			})
		).map(row => {
			const { user: _user, ...fields } = record(row)!.toObject();
			return plain(fields);
		}),
};

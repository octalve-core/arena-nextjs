import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { recordOf, slugOf, writeColumns } from "./values";
import type { ManualAccountRepository } from "../manual-account.repository";

const record = (row: any) => recordOf(row, { userId: "user" });

const WRITES = {
	text: ["account_number", "account_name", "bank_name", "bank_code", "domain"],
	trim: ["account_number", "account_name", "bank_name", "bank_code"],
	ids: { user: "userId" },
} as const;

/** Bank accounts the agent shows customers to pay into by hand. */
export const postgresManualAccountRepository: ManualAccountRepository = {
	findByAccount: async (bank_code, account_number) =>
		typeof bank_code === "string" && typeof account_number === "string"
			? record(
					await exec().manualBank.findFirst({
						where: { bank_code, account_number },
						orderBy: { createdAt: "asc" },
					})
				)
			: null,
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().manualBank.findUnique({ where: { id: key } }))
			: null;
	},
	list: async () =>
		(
			await exec().manualBank.findMany({
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
			})
		).map(row => record(row)!),
	create: async data => {
		const set = writeColumns(data, WRITES);
		return record(
			await exec().manualBank.create({
				data: {
					id: newId(),
					slug: slugOf(set.account_name, set.bank_code),
					...set,
				} as any,
			})
		)!;
	},
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(await exec().manualBank.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
};

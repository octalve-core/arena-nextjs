import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { transactionRecord } from "./transaction";
import { recordOf, writeColumns } from "./values";
import type { WebhookRepository } from "../webhook.repository";

/** A webhook with the transaction it is about (the model autopopulated it). */
const record = (row: any) => {
	if (!row) return null;
	const { transaction, ...rest } = row;
	const out = recordOf(rest, { userId: "user", transactionId: "transaction" })!;
	if (transaction) out.transaction = transactionRecord(transaction);
	return out;
};

const WRITES = {
	plain: ["attempt", "code"],
	json: ["response"],
} as const;

export const postgresWebhookRepository: WebhookRepository = {
	forTransaction: async (user, transaction) => {
		const userId = idOf(user);
		const transactionId = idOf(transaction);
		if (!userId || !transactionId) return null;
		return record(
			await exec().webhook.findFirst({
				where: { userId, transactionId },
				orderBy: { createdAt: "asc" },
				include: { transaction: true },
			})
		);
	},
	create: async (user, transaction) => {
		const userId = idOf(user);
		const transactionId = idOf(transaction);
		if (!userId || !transactionId)
			throw new TypeError("A webhook needs a person and a transaction");
		return record(
			await exec().webhook.create({
				data: { id: newId(), userId, transactionId },
			})
		);
	},
	recordAttempt: async (id, attempt) => {
		const key = idOf(id);
		if (!key) return null;
		const set = writeColumns(attempt, WRITES);
		for (const field of ["attempt", "code"] as const)
			if (
				set[field] !== undefined &&
				set[field] !== null &&
				!Number.isInteger(Number(set[field]))
			)
				throw new TypeError(`"${field}" must be a whole number`);
		const claim = idOf(id);
		return inUnit(async tx => {
			const before = await tx.webhook.findUnique({
				where: { id: claim! },
				include: { transaction: true },
			});
			if (!before) return null;
			await tx.webhook.update({ where: { id: claim! }, data: set });
			return record(before); // as it was, as `findByIdAndUpdate` answered
		});
	},
};

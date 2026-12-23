import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { recordOf, writeColumns } from "./values";
import type { ApiKeyRepository } from "../api-key.repository";

const record = (row: any) => recordOf(row, { userId: "user" });

const KEYS = { text: ["test_key", "live_key"], trim: ["test_key", "live_key"] };

export const postgresApiKeyRepository: ApiKeyRepository = {
	findByKey: async (level, key) =>
		typeof key === "string" && key
			? record(
					await exec().apiKey.findUnique({
						where: level === "live" ? { live_key: key } : { test_key: key },
					})
				)
			: null,
	findForUser: async user => {
		const userId = idOf(user);
		return userId
			? record(await exec().apiKey.findUnique({ where: { userId } }))
			: null;
	},
	showFor: async user => {
		const userId = idOf(user);
		if (!userId) return null;
		const row = await exec().apiKey.findUnique({
			where: { userId },
			select: { id: true, live_key: true, test_key: true, webhook: true },
		});
		if (!row) return null;
		// an address not set is not there at all, as it was when the record had no such field
		const { webhook, ...rest } = row;
		return record(webhook === null ? rest : row);
	},
	isTaken: async (kind, key) =>
		typeof key === "string" &&
		!!(await exec().apiKey.findUnique({
			where: kind === "live_key" ? { live_key: key } : { test_key: key },
			select: { id: true },
		})),
	create: async data => {
		const userId = idOf(data.user);
		if (!userId) throw new TypeError('"user" must be an id');
		return record(
			await exec().apiKey.create({
				data: { id: newId(), userId, ...writeColumns(data, KEYS) } as any,
			})
		)!;
	},
	/** Answers the record as it was, as `findByIdAndUpdate` did. */
	setKeys: async (id, keys) => {
		const key = idOf(id);
		if (!key) return null;
		const set = writeColumns(keys, KEYS);
		return inUnit(async tx => {
			const before = await tx.apiKey.findUnique({ where: { id: key } });
			if (!before) return null;
			await tx.apiKey.update({ where: { id: key }, data: set });
			return record(before);
		});
	},
	setWebhook: async (id, webhook) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().apiKey.update({
					where: { id: key },
					data: { webhook: webhook === null ? null : String(webhook) },
				})
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
};

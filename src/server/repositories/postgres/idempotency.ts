import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { recordOf, writeColumns } from "./values";
import type { IdempotencyRepository } from "../idempotency.repository";

const record = (row: any) => recordOf(row, { userId: "user" });

/** How often a request sweeps every stale key, not only its own (an indexed delete: cheap). */
const SWEEP_ONE_IN = 100;

const KEY = {
	text: ["key", "scope", "requestHash"],
	trim: ["key", "scope", "requestHash"],
};

export const postgresIdempotencyRepository: IdempotencyRepository = {
	/**
	 * Records that the request has started, unless it was already recorded. The INSERT that creates the row is the one
	 * that owns the request; a second one at the same moment waits for the first, does nothing, and reads the row.
	 */
	begin: async input => {
		const userId = idOf(input.user);
		if (!userId) throw new TypeError('"user" must be an id');
		const { key, scope, requestHash } = writeColumns(input, KEY);
		// MongoDB forgot a key two days after it was made (a time-to-live index); here the row says when it is stale.
		// A stale one under this very key is gone before the key is looked at, and now and then all stale ones are
		// swept, so the table does not need a job of its own.
		await exec().idempotencyKey.deleteMany({
			where:
				Math.random() < SWEEP_ONE_IN
					? { expiresAt: { lt: new Date() } }
					: { userId, key, scope, expiresAt: { lt: new Date() } },
		});
		const created = await exec().idempotencyKey.createMany({
			data: [{ id: newId(), userId, key, scope, requestHash }],
			skipDuplicates: true,
		});
		const row = await exec().idempotencyKey.findUnique({
			where: { userId_key_scope: { userId, key, scope } },
		});
		return { record: record(row), isNew: created.count === 1 };
	},
	finish: async (id, answer) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().idempotencyKey.update({
					where: { id: key },
					data: {
						status: answer.status,
						responseStatus: answer.responseStatus,
						responseBody: writeColumns(
							{ responseBody: answer.responseBody ?? null },
							{ json: ["responseBody"] }
						).responseBody,
						lastRunAt: new Date(),
					},
				})
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
};

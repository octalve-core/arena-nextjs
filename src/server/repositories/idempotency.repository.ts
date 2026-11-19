import IdempotencyKeyModel from "../models/idempotency-key.model";

/** What a person's retried request is remembered by (ADR 0014: a request is answered once, however often it is sent). */
export const idempotencyRepository = {
	/**
	 * Records that this person's request under this key and route has started, unless it was already recorded;
	 * answers the record either way, and whether this call is the one that created it (one writer wins).
	 */
	begin: async (record: {
		user: unknown;
		key: string;
		scope: string;
		requestHash: string;
	}) => {
		const { user, key, scope } = record;
		const write: any = await IdempotencyKeyModel.findOneAndUpdate(
			{ user, key, scope },
			{
				$setOnInsert: {
					...record,
					status: "in_progress",
					lastRunAt: new Date(),
				},
			},
			{ upsert: true, new: true, rawResult: true }
		);
		return {
			record: write?.value,
			isNew: !write?.lastErrorObject?.updatedExisting,
		};
	},
	/** Keeps the answer that was given, so a retry gets the same one. */
	finish: (
		id: unknown,
		answer: {
			status: "completed" | "failed";
			responseStatus: number;
			responseBody: unknown;
		}
	) =>
		IdempotencyKeyModel.findByIdAndUpdate(id, {
			...answer,
			lastRunAt: new Date(),
		}),
};

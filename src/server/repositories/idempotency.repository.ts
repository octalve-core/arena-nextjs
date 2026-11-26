import { postgresIdempotencyRepository } from "./postgres/idempotency";

/** What a person's retried request is remembered by (ADR 0014: a request is answered once, however often it is sent). */
export interface IdempotencyRepository {
	/**
	 * Records that this person's request under this key and route has started, unless it was already recorded;
	 * answers the record either way, and whether this call is the one that created it (one writer wins).
	 */
	begin(record: {
		user: unknown;
		key: string;
		scope: string;
		requestHash: string;
	}): PromiseLike<{ record: any; isNew: boolean }>;
	/** Keeps the answer that was given, so a retry gets the same one. */
	finish(
		id: unknown,
		answer: {
			status: "completed" | "failed";
			responseStatus: number;
			responseBody: unknown;
		}
	): PromiseLike<any>;
}

export const idempotencyRepository: IdempotencyRepository =
	postgresIdempotencyRepository;

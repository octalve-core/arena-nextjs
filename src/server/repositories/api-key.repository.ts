import { postgresApiKeyRepository } from "./postgres/api-key";

/** A reseller's API keys (one live and one test key per person). */
export interface ApiKeyRepository {
	/** The key record a presented key belongs to; `level` is the part of the key after the first `_` ("live" or other = test). */
	findByKey(level: string | undefined, key: string): PromiseLike<any>;
	/** The person's key record (with the address the reseller wants to be told at). */
	findForUser(user: unknown): PromiseLike<any>;
	/** What the person is shown of their keys: both keys and the address. */
	showFor(user: unknown): PromiseLike<any>;
	/** Does somebody already have this key? `kind` is the key's field. */
	isTaken(kind: "test_key" | "live_key", key: string): PromiseLike<boolean>;
	create(data: {
		user: unknown;
		test_key: string;
		live_key: string;
	}): PromiseLike<any>;
	/** Answers the record as it was before the change. */
	setKeys(
		id: unknown,
		keys: { test_key: string; live_key: string }
	): PromiseLike<any>;
	setWebhook(id: unknown, webhook: string): PromiseLike<any>;
}

export const apiKeyRepository: ApiKeyRepository = postgresApiKeyRepository;

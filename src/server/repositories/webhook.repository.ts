import { postgresWebhookRepository } from "./postgres/webhook";

/** The record of telling a reseller about a transaction: how many times it was tried and what they answered. */
/** What the webhook repository does, whichever database answers. */
export interface WebhookRepository {
	forTransaction(user: unknown, transaction: unknown): PromiseLike<any>;
	create(user: unknown, transaction: unknown): PromiseLike<any>;
	recordAttempt(
		id: unknown,
		attempt: { attempt: number; code: number; response: unknown }
	): PromiseLike<any>;
}

export const webhookRepository: WebhookRepository = postgresWebhookRepository;

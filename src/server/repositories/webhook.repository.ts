import WebhookModel from "../models/webhook.model";
import { byStore } from "../lib/data-store";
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

const mongoWebhook: WebhookRepository = {
	forTransaction: (user: unknown, transaction: unknown) =>
		WebhookModel.findOne({ user, transaction }),
	create: async (user: unknown, transaction: unknown) => {
		const doc = new WebhookModel({ user, transaction });
		await doc.save();
		return doc;
	},
	recordAttempt: (
		id: unknown,
		attempt: { attempt: number; code: number; response: unknown }
	) => WebhookModel.findByIdAndUpdate(id, attempt),
};

export const webhookRepository: WebhookRepository = byStore({
	mongo: mongoWebhook,
	postgres: postgresWebhookRepository,
});

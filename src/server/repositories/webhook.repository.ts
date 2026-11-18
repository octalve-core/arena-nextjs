import WebhookModel from "../models/webhook.model";

/** The record of telling a reseller about a transaction: how many times it was tried and what they answered. */
export const webhookRepository = {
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

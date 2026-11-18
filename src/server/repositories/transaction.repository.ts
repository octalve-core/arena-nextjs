import TransactionModel from "../models/transaction.model";
import { nextSerialNo } from "../lib/serial";
import { inSession } from "../lib/transaction";

export const transactionRepository = {
	create: async (data: object) => {
		const doc = new TransactionModel(data);
		await doc.save(inSession());
		return doc;
	},
	findById: (id: unknown) => TransactionModel.findById(id, null, inSession()),
	findByReference: (reference: unknown) =>
		TransactionModel.findOne({ reference }, null, inSession()),
	/** The transaction with the person it belongs to, for showing it; the agent's profit only to the agent. */
	findForDisplay: (id: unknown, hideProfit: boolean) =>
		TransactionModel.findById(id)
			.populate("user", "firstName lastName email telephone")
			.select(hideProfit ? "-profit" : ""),
	update: (id: unknown, data: object) =>
		TransactionModel.findByIdAndUpdate(id, data, inSession({ new: true })),
	remove: (id: unknown) => TransactionModel.findByIdAndDelete(id, inSession()),
	/** What the person has spent on completed purchases, in all. */
	totalSuccessfulAmount: async (userId: unknown) => {
		const done = await TransactionModel.find({ user: userId, status: true });
		return done.reduce((sum: number, t: any) => sum + Number(t?.amount), 0);
	},
	/** Everything the person bought, newest first, with who they are. */
	historyOfUser: (userId: unknown) =>
		TransactionModel.find({ user: userId })
			.populate("user", "avatar lastName firstName email telephone")
			.sort("-createdAt"),
	nextSerial: (category: string, query?: object) =>
		nextSerialNo(TransactionModel as any, category, query),

	/**
	 * Changes a transaction ONLY while it is still in the state the caller saw, in one update, and returns the
	 * transaction as it was before (null when somebody else changed it first). The caller moves money only when
	 * it got the transaction back: two confirmations at the same moment used to both pass the "is it still
	 * pending?" check and both move the money.
	 */
	changeIf: (id: unknown, whileState: object, data: object) =>
		TransactionModel.findOneAndUpdate(
			{ _id: id, ...whileState },
			data,
			inSession({ new: false })
		),
};

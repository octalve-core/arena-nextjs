import WalletHistory from "../models/wallet-history.model";
import { nextSerialNo } from "../lib/serial";
import { inSession } from "../lib/transaction";

export const walletHistoryRepository = {
	create: async (data: object) => {
		const doc = new WalletHistory(data);
		await doc.save(inSession());
		return doc;
	},
	find: (query: object) => WalletHistory.find(query, null, inSession()),
	findOne: (query: object) => WalletHistory.findOne(query, null, inSession()),
	findById: (id: unknown) => WalletHistory.findById(id, null, inSession()),
	findForTransaction: (transactionId: unknown) =>
		WalletHistory.findOne({ transaction: transactionId }, null, inSession()),
	removeForTransaction: (transactionId: unknown) =>
		WalletHistory.findOneAndDelete({ transaction: transactionId }, inSession()),
	update: (id: unknown, data: object) =>
		WalletHistory.findByIdAndUpdate(id, data, inSession({ new: true })),
	remove: (id: unknown) => WalletHistory.findByIdAndDelete(id, inSession()),
	/** The person's wallet top-ups, newest first, with who they are. */
	topUpsOfUser: (userId: unknown) =>
		WalletHistory.find({ user: userId, title: "wallet" })
			.populate("user", "avatar lastName firstName email telephone")
			.sort("-createdAt"),
	nextSerial: (category: string, query?: object) =>
		nextSerialNo(WalletHistory as any, category, query),
};

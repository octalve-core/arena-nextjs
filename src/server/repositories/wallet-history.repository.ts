import WalletHistory from "../models/wallet-history.model";
import { nextSerialNo } from "../lib/serial";

export const walletHistoryRepository = {
	create: async (data: object) => {
		const doc = new WalletHistory(data);
		await doc.save();
		return doc;
	},
	find: (query: object) => WalletHistory.find(query),
	findOne: (query: object) => WalletHistory.findOne(query),
	findById: (id: unknown) => WalletHistory.findById(id),
	findForTransaction: (transactionId: unknown) =>
		WalletHistory.findOne({ transaction: transactionId }),
	removeForTransaction: (transactionId: unknown) =>
		WalletHistory.findOneAndDelete({ transaction: transactionId }),
	update: (id: unknown, data: object) =>
		WalletHistory.findByIdAndUpdate(id, data, { new: true }),
	remove: (id: unknown) => WalletHistory.findByIdAndDelete(id),
	nextSerial: (category: string, query?: object) =>
		nextSerialNo(WalletHistory as any, category, query),
};

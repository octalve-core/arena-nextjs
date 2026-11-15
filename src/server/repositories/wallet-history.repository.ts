import WalletHistory from "../models/wallet-history.model";
import { nextSerialNo } from "../lib/serial";

export const walletHistoryRepository = {
	create: async (data: object) => {
		const doc = new WalletHistory(data);
		await doc.save();
		return doc;
	},
	remove: (id: unknown) => WalletHistory.findByIdAndDelete(id),
	nextSerial: (category: string, query?: object) =>
		nextSerialNo(WalletHistory as any, category, query),
};

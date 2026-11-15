import TransactionModel from "../models/transaction.model";
import { nextSerialNo } from "../lib/serial";

export const transactionRepository = {
	create: async (data: object) => {
		const doc = new TransactionModel(data);
		await doc.save();
		return doc;
	},
	remove: (id: unknown) => TransactionModel.findByIdAndDelete(id),
	nextSerial: (category: string, query?: object) =>
		nextSerialNo(TransactionModel as any, category, query),
};

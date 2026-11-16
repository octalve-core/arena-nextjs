import mongoose from "mongoose";
import TransactionModel from "../../src/server/models/transaction.model";
import WalletHistoryModel from "../../src/server/models/wallet-history.model";
import WalletModel from "../../src/server/models/wallet.model";

/**
 * The same purchase as purchase.pg.ts, on MongoDB with a multi-document transaction (needs a replica set; a
 * standalone server refuses transactions). It is the option that gives the same all-or-nothing guarantee without
 * leaving MongoDB: the app's `rollBack` (purchase.service.ts) would become `withTransaction`.
 */
export class Insufficient extends Error {}

export async function purchaseMongoTx(spec: {
	userId: mongoose.Types.ObjectId;
	amount: number;
	commissionPercent: number;
	failAfter?: 1 | 2 | 3;
}) {
	const session = await mongoose.startSession();
	try {
		let transactionId: unknown;
		await session.withTransaction(async () => {
			const debited = await WalletModel.findOneAndUpdate(
				{ user: spec.userId, available: { $gte: spec.amount } },
				{ $inc: { available: -spec.amount } },
				{ new: true, session }
			);
			if (!debited) throw new Insufficient("Insuffient wallet fund");
			if (spec.failAfter === 1)
				throw new Error("injected failure after the debit");

			const [tx] = await TransactionModel.create(
				[
					{
						user: spec.userId,
						item_id: `TN|A|${Date.now()}`,
						amount: spec.amount,
						reference: `ref-${Date.now()}-${Math.random()}`,
						charged: true,
						properties: { resData: { code: 200 } },
					},
				],
				{ session }
			);
			transactionId = tx._id;
			if (spec.failAfter === 2)
				throw new Error("injected failure after the transaction");

			await WalletHistoryModel.create(
				[
					{
						transaction: tx._id,
						user: spec.userId,
						amount: spec.amount,
						prevBalance: debited.available + spec.amount,
						balance: debited.available,
					},
				],
				{ session }
			);
			if (spec.failAfter === 3)
				throw new Error("injected failure after the history");

			await WalletModel.updateOne(
				{ user: spec.userId },
				{ $inc: { commission: (spec.commissionPercent / 100) * spec.amount } },
				{ session }
			);
		});
		return transactionId;
	} finally {
		await session.endSession();
	}
}

import mongoose from "mongoose";
import moment from "moment";
import TransactionModel from "../models/transaction.model";
import { todaysSalesFilter } from "../../shared/roles";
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
	/**
	 * What the dashboard shows about completed sales (code 200), in the +01 time zone: the monthly and daily
	 * totals of everyone's sales for an agent (`dash1`, `dash2`) or of the person's own for anyone else, and always
	 * the person's own (`dash3`, `dash4`); plus how many sales count for "today" (all of them for someone who sees
	 * every record, the person's own otherwise). Aggregation pipelines: rewritten as SQL in stage 4 of ADR 0015.
	 */
	salesSummary: async (
		user: { _id?: unknown; privilege?: string; isAdmin?: boolean },
		domain: string
	) => {
		const monthly = [
			{
				$group: {
					_id: {
						month: { $month: { date: "$createdAt", timezone: "+01" } },
						year: { $year: { date: "$createdAt", timezone: "+01" } },
					},
					total: { $sum: "$amount" },
					count: { $sum: 1 },
				},
			},
		];
		const daily = [
			{
				$group: {
					_id: {
						day: { $dayOfYear: { date: "$createdAt", timezone: "+01" } },
						month: { $month: { date: "$createdAt", timezone: "+01" } },
						year: { $year: { date: "$createdAt", timezone: "+01" } },
					},
					total: { $sum: "$amount" },
					count: { $sum: 1 },
				},
			},
		];
		const own: any = {
			$match: {
				user: (mongoose.Types.ObjectId as any)(user._id),
				domain,
				status: true,
				code: 200,
			},
		};
		const everyones: any = {
			$match: { domain, status: true, code: 200 },
		};
		const first = user.privilege === "agent" ? everyones : own;
		const since = moment().startOf("day").subtract(1, "hour").toISOString();
		const [dash1, dash2, dash3, dash4, dayCount] = await Promise.all([
			TransactionModel.aggregate([first, ...monthly]),
			TransactionModel.aggregate([first, ...daily]),
			TransactionModel.aggregate([own, ...monthly]),
			TransactionModel.aggregate([own, ...daily]),
			TransactionModel.countDocuments(todaysSalesFilter(user, domain, since)),
		]);
		return { dash1, dash2, dash3, dash4, dayCount };
	},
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

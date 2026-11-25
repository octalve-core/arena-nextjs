import mongoose from "mongoose";
import moment from "moment";
import TransactionModel from "../models/transaction.model";
import { todaysSalesFilter } from "../../shared/roles";
import { nextSerialNo, type SerialScope } from "../lib/serial";
import { byStore } from "../lib/data-store";
import { inSession } from "../lib/transaction";
import { postgresTransactionRepository } from "./postgres/transaction";
import { paged } from "./paging";

/** What a transactions list may be narrowed by. The `*Like` words match anywhere, ignoring case. */
export interface TransactionCriteria {
	domain?: string;
	user?: unknown;
	type?: string;
	/** Completed sales only: `status` true and code 200 (a `code` below replaces the 200). */
	delivered?: boolean;
	/** The first moment, and optionally the end, of the time the transaction was made in. */
	since?: string;
	before?: string;
	categoryLike?: string;
	/** Replaces `type`. */
	typeLike?: string;
	networkLike?: string;
	code?: number;
	/** Matches the item id, the description or the reference. */
	search?: string;
}

const filterOf = (c: TransactionCriteria) => {
	const filter: any = { domain: c.domain };
	if (c.user !== undefined) filter.user = c.user;
	if (c.type !== undefined) filter.type = c.type;
	if (c.delivered) {
		filter.status = true;
		filter.code = 200;
	}
	if (c.since)
		filter.createdAt = c.before
			? { $gte: c.since, $lt: c.before }
			: { $gte: c.since };
	if (c.categoryLike)
		filter.transactionType = { $regex: c.categoryLike, $options: "i" };
	if (c.typeLike) filter.type = { $regex: c.typeLike, $options: "i" };
	if (c.networkLike)
		filter["properties.network"] = { $regex: c.networkLike, $options: "i" };
	if (c.code) filter.code = c.code;
	if (c.search) {
		const like = { $regex: c.search, $options: "i" };
		filter.$or = [
			{ item_id: like },
			{ description: like },
			{ reference: like },
		];
	}
	return filter;
};

/** What the agent's statistics add up: completed live sales, narrowed by kind, category and network. */
export interface SalesFilter {
	type?: string;
	typeLike?: string;
	categoryLike?: string;
	networkLike?: string;
}

const salesMatch = (f: SalesFilter) => {
	const match: any = { status: true, code: 200, domain: "live" };
	if (f.type) match.type = f.type;
	if (f.typeLike) match.type = { $regex: f.typeLike, $options: "i" };
	if (f.categoryLike)
		match.transactionType = { $regex: f.categoryLike, $options: "i" };
	if (f.networkLike)
		match["properties.network"] = { $regex: f.networkLike, $options: "i" };
	return match;
};

/**
 * The state a claim is made in: the provider's answer is still this code (`resCode`: what the provider last said, as
 * `properties.resData.code`), or the transaction's own `code` is this one, or is anything but this one. The same
 * three guards on both databases; a repository turns one into its own condition.
 */
export type ClaimGuard =
	{ resCode: number } | { code: number } | { codeIsNot: number };

const claimFilter = (guard: ClaimGuard): object =>
	"resCode" in guard
		? { "properties.resData.code": guard.resCode }
		: "code" in guard
			? { code: guard.code }
			: { code: { $ne: guard.codeIsNot } };

/** What the transaction repository does, whichever database answers (tests/contracts/transaction-repository.contract.ts). */
export interface TransactionRepository {
	create(data: object): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	findByReference(reference: unknown): PromiseLike<any>;
	findForDisplay(id: unknown, hideProfit: boolean): PromiseLike<any>;
	update(id: unknown, data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	totalSuccessfulAmount(userId: unknown): PromiseLike<number>;
	historyOfUser(userId: unknown): PromiseLike<any[]>;
	salesSummary(
		user: { _id?: unknown; privilege?: string; isAdmin?: boolean },
		domain: string
	): PromiseLike<{
		dash1: any[];
		dash2: any[];
		dash3: any[];
		dash4: any[];
		dayCount: number;
	}>;
	pageOf(
		criteria: TransactionCriteria,
		requestQuery: Record<string, unknown> | undefined,
		showProfit: boolean
	): PromiseLike<{ data: any[]; total: number }>;
	periodTotals(
		filter: SalesFilter,
		field?: "amount" | "profit"
	): PromiseLike<{ monthly: any[]; daily: any[]; weekly: any[] }>;
	findApiTransaction(id: unknown): PromiseLike<any>;
	nextSerial(category: string, scope?: SerialScope): PromiseLike<string>;
	changeIf(id: unknown, guard: ClaimGuard, data: object): PromiseLike<any>;
}

const mongoTransactionRepository: TransactionRepository = {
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
	/**
	 * A page of the transactions that match, with who made each (and the agent's profit only when `showProfit`),
	 * and how many match in all. The request's `page`, `limit` and `sort` apply; the newest come first by default.
	 */
	pageOf: async (
		criteria: TransactionCriteria,
		requestQuery: Record<string, unknown> | undefined,
		showProfit: boolean
	) => {
		const filter = filterOf(criteria);
		const data = await paged(
			TransactionModel.find(filter),
			requestQuery,
			"-createdAt"
		)
			.populate("user", "firstName lastName email telephone")
			.select(showProfit ? "" : "-profit");
		const total = await TransactionModel.countDocuments(filter);
		return { data, total };
	},
	/**
	 * What the agent's statistics page adds up for the completed live sales that match: per month, per day of the
	 * year and per week, in the +01 time zone, of `field` (the sale's amount, or the profit on it). Aggregation
	 * pipelines: rewritten as SQL in stage 4 of ADR 0015.
	 */
	periodTotals: async (
		filter: SalesFilter,
		field: "amount" | "profit" = "amount"
	) => {
		const when = { date: "$createdAt", timezone: "+01" };
		const group = (id: object) => ({
			$group: { _id: id, total: { $sum: `$${field}` }, count: { $sum: 1 } },
		});
		const match = { $match: salesMatch(filter) };
		const [monthly, daily, weekly] = await Promise.all([
			TransactionModel.aggregate([
				match,
				group({ month: { $month: when }, year: { $year: when } }),
			]),
			TransactionModel.aggregate([
				match,
				group({ day: { $dayOfYear: when }, year: { $year: when } }),
			]),
			TransactionModel.aggregate([
				match,
				group({ week: { $week: when }, year: { $year: when } }),
			]),
		]);
		return { monthly, daily, weekly };
	},
	/** A transaction made through the reseller API. */
	findApiTransaction: (id: unknown) =>
		TransactionModel.findOne({ channel: "api", _id: id }),
	nextSerial: (category: string, scope?: SerialScope) =>
		nextSerialNo(TransactionModel as any, category, scope),

	/**
	 * Changes a transaction ONLY while it is still in the state the caller saw, in one update, and returns the
	 * transaction as it was before (null when somebody else changed it first). The caller moves money only when
	 * it got the transaction back: two confirmations at the same moment used to both pass the "is it still
	 * pending?" check and both move the money.
	 */
	changeIf: (id: unknown, guard: ClaimGuard, data: object) =>
		TransactionModel.findOneAndUpdate(
			{ _id: id, ...claimFilter(guard) },
			data,
			inSession({ new: false })
		),
};

export const transactionRepository: TransactionRepository = byStore({
	mongo: mongoTransactionRepository,
	postgres: postgresTransactionRepository,
});

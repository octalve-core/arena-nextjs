import PendingHistoryModel from "../models/pending-history.model";
import { byStore } from "../lib/data-store";
import { inSession } from "../lib/transaction";
import { postgresPendingHistoryRepository } from "./postgres/pending-history";
import { paged } from "./paging";
import { userRepository } from "./user.repository";

const DECIDED = ["approved", "declined"];

/**
 * Narrows `find` to fundings of the people whose name, e-mail or telephone number contains `search`, or whose
 * amount equals it. A search that matches nobody lists nobody (ISS-0045).
 */
const withSearch = async (find: any, search: any) => {
	if (!search) return find;
	const users = await userRepository.idsMatching(search);
	let any: any[] = [];
	if (!isNaN(search)) any = [...any, { amount: search }];
	if (users.length > 0) any = [...any, { user: { $in: users } }];
	// a search nobody matches lists nobody (an empty `$or` is dropped by Mongoose, which used to list everything:
	// ISS-0045): `_id $in []` matches no row
	if (any.length === 0) return { ...find, _id: { $in: [] } };
	return { ...find, $or: any };
};

/**
 * True when the database refused a record because another one already holds the same funding key: MongoDB's duplicate
 * key error (11000) on its unique index, or PostgreSQL's unique violation (Prisma P2002) on `funding_key`.
 */
export const isDuplicateFundingKey = (error: any): boolean =>
	(error?.code === 11000 &&
		(error?.keyPattern?.fundingKey !== undefined ||
			String(error?.message).includes("fundingKey"))) ||
	(error?.code === "P2002" &&
		String(
			error?.meta?.driverAdapterError?.cause?.constraint?.index ?? ""
		).includes("funding_key"));

/** What the pending-history repository does, whichever database answers (tests/contracts/pending-history-repository.contract.ts). */
export interface PendingHistoryRepository {
	create(data: object): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	findByNestedReference(reference: unknown): PromiseLike<any>;
	findByEitherReference(reference: string): PromiseLike<any>;
	findByTransferCode(transferCode: string): PromiseLike<any>;
	findByMonnifyReference(transactionReference: unknown): PromiseLike<any>;
	findByFlutterwaveRef(flwRef: unknown): PromiseLike<any>;
	findByFundingKey(fundingKey: string): PromiseLike<any>;
	update(id: unknown, data: object): PromiseLike<any>;
	updateOpenCardPayment(
		reference: unknown,
		userId: unknown,
		data: object
	): PromiseLike<any>;
	decide(id: unknown, action: "approved" | "declined"): PromiseLike<any>;
	settleUnlessSuccess(id: unknown, data: object): PromiseLike<any>;
	setAction(id: unknown, action: string): PromiseLike<any>;
	findDetailed(id: unknown): PromiseLike<any>;
	fundingByProvider(): PromiseLike<
		Record<string, { monthly: any[]; daily: any[]; weekly: any[] }>
	>;
	pageAwaitingApproval(
		options: { domain: string; type: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	pageOfProviderFundings(
		options: { provider: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
}

/** Fundings and transfers that wait for (or record) the agent's decision. */
const mongoPendingHistoryRepository: PendingHistoryRepository = {
	create: async (data: object) => {
		const doc = new PendingHistoryModel(data);
		await doc.save(inSession());
		return doc;
	},
	findById: (id: unknown) =>
		PendingHistoryModel.findById(id, null, inSession()),
	remove: (id: unknown) =>
		PendingHistoryModel.findByIdAndDelete(id, inSession()),
	/** The funding recorded from the client's verification of a payment (the provider's answer is nested once more). */
	findByNestedReference: (reference: unknown) =>
		PendingHistoryModel.findOne(
			{ "data.data.reference": reference },
			null,
			inSession()
		),
	/** The funding for a payment reference, whether the webhook (`data.reference`) or the client (`data.data.reference`) stored it. */
	findByEitherReference: (reference: string) =>
		PendingHistoryModel.findOne(
			{
				$or: [
					{ "data.reference": reference },
					{ "data.data.reference": reference },
				],
			},
			null,
			inSession()
		),
	findByTransferCode: (transferCode: string) =>
		PendingHistoryModel.findOne(
			{ "data.transfer_code": transferCode },
			null,
			inSession()
		),
	findByMonnifyReference: (transactionReference: unknown) =>
		PendingHistoryModel.findOne(
			{ "data.transactionReference": transactionReference },
			null,
			inSession()
		),
	findByFlutterwaveRef: (flwRef: unknown) =>
		PendingHistoryModel.findOne({ "data.flw_ref": flwRef }, null, inSession()),
	update: (id: unknown, data: object) =>
		PendingHistoryModel.findByIdAndUpdate(id, data, inSession({ new: true })),
	/** Updates a person's still-open card payment, found by the reference the provider gave. */
	updateOpenCardPayment: (reference: unknown, userId: unknown, data: object) =>
		PendingHistoryModel.findOneAndUpdate(
			{ "data.reference": reference, user: userId },
			data,
			inSession({ new: true })
		),
	findByFundingKey: (fundingKey: string) =>
		PendingHistoryModel.findOne({ fundingKey }, null, inSession()),

	/**
	 * Records the agent's decision ONLY if nobody has decided yet, in one update. Returns the record as it was
	 * before (so the decision can be undone if the money cannot be moved), or null when it was already decided:
	 * two approvals at the same moment used to both pass the "already approved?" check and credit twice.
	 */
	decide: (id: unknown, action: "approved" | "declined") =>
		PendingHistoryModel.findOneAndUpdate(
			{ _id: id, action: { $nin: DECIDED } },
			{ action },
			inSession({ new: false })
		),
	/**
	 * Settles a funding that was recorded as pending ONLY while it is not yet recorded as a success, in one update,
	 * and returns it as it was (null when somebody settled it first). Only the caller that gets a document back moves
	 * the money: the provider delivers the same event twice, sometimes at the same moment.
	 */
	settleUnlessSuccess: (id: unknown, data: object) =>
		PendingHistoryModel.findOneAndUpdate(
			{ _id: id, statusText: { $not: /^success$/i } },
			data,
			inSession({ new: false })
		),
	setAction: (id: unknown, action: string) =>
		PendingHistoryModel.findByIdAndUpdate(
			id,
			{ action },
			inSession({ new: true })
		),

	/** The record with the people and wallet histories it refers to, for showing to the agent. */
	findDetailed: (id: unknown) =>
		PendingHistoryModel.findById(id)
			.populate("user", "avatar lastName firstName email telephone")
			.populate("wallet wallet2")
			.populate({
				path: "wallet2",
				populate: {
					path: "user",
					select: "avatar lastName firstName email telephone",
				},
			}),

	/**
	 * Approved live fundings grouped by month, week and day (+01 time zone) for each funding provider: what the
	 * agent's provider statistics chart. Aggregation pipelines: rewritten as SQL in stage 4 of ADR 0015.
	 */
	fundingByProvider: async () => {
		const group = (unit: "month" | "week" | "day") => {
			const part: Record<string, object> = {
				week: { $week: { date: "$createdAt", timezone: "+01" } },
				day: { $dayOfYear: { date: "$createdAt", timezone: "+01" } },
				month: { $month: { date: "$createdAt", timezone: "+01" } },
			};
			return {
				$group: {
					_id: {
						[unit]: part[unit],
						year: { $year: { date: "$createdAt", timezone: "+01" } },
					},
					total: { $sum: "$amount" },
					count: { $sum: 1 },
				},
			};
		};
		const one = async (provider: string) => {
			const match = {
				$match: { domain: "live", action: "approved", provider },
			};
			const [monthly, daily, weekly] = await Promise.all([
				PendingHistoryModel.aggregate([match, group("month")]),
				PendingHistoryModel.aggregate([match, group("day")]),
				PendingHistoryModel.aggregate([match, group("week")]),
			]);
			return { monthly, daily, weekly };
		};
		const [flutterwave, monnify, paystack, budpay, manual] = await Promise.all(
			["flutterwave", "monnify", "paystack", "budpay", "manual"].map(one)
		);
		return { flutterwave, monnify, paystack, budpay, manual };
	},

	/**
	 * One page of fundings and transfers still waiting for the agent (not approved), of one type ("virtual",
	 * "card", "transfer"), in a domain, newest first, with the people and wallet entries, and how many there are.
	 */
	pageAwaitingApproval: async (
		options: { domain: string; type: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	) => {
		let find: any = {
			domain: options.domain,
			action: { $nin: ["approved"] },
			type: options.type,
		};
		find = await withSearch(find, options.search);
		const data = await paged(
			PendingHistoryModel.find(find),
			requestQuery,
			"-createdAt"
		)
			.populate("user", "avatar lastName firstName email telephone")
			.populate("wallet wallet2")
			.populate({
				path: "wallet2",
				populate: {
					path: "user",
					select: "avatar lastName firstName email telephone",
				},
			});
		return { data, total: await PendingHistoryModel.countDocuments(find) };
	},
	/** One page of the fundings made through one provider, newest first, without the provider's payload. */
	pageOfProviderFundings: async (
		options: { provider: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	) => {
		let find: any = {
			provider: options.provider?.toLowerCase(),
			wallet: { $exists: true },
		};
		find = await withSearch(find, options.search);
		const data = await paged(
			PendingHistoryModel.find(find),
			requestQuery,
			"-createdAt"
		)
			.populate(
				"user wallet",
				"avatar lastName firstName email type balance amount prevBalance item_id"
			)
			.select("-data");
		return { data, total: await PendingHistoryModel.countDocuments(find) };
	},
};

export const pendingHistoryRepository: PendingHistoryRepository = byStore({
	mongo: mongoPendingHistoryRepository,
	postgres: postgresPendingHistoryRepository,
});

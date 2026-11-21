import WalletHistory from "../models/wallet-history.model";
import { nextSerialNo, type SerialScope } from "../lib/serial";
import { byStore } from "../lib/data-store";
import { inSession } from "../lib/transaction";
import { paged } from "./paging";
import { postgresWalletHistoryRepository } from "./postgres/wallet-history";

/** What the wallet-history repository does, whichever database answers (tests/contracts/wallet-history-repository.contract.ts). */
export interface WalletHistoryRepository {
	create(data: object): PromiseLike<any>;
	findByIds(ids: unknown): PromiseLike<any[]>;
	findReferralPayments(user: unknown, referee: unknown): PromiseLike<any[]>;
	findByData(
		key: "transactionReference" | "flw_ref" | "reference",
		value: unknown
	): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	findByFlutterwaveRef(flwRef: unknown): PromiseLike<any>;
	findForTransaction(transactionId: unknown): PromiseLike<any>;
	removeForTransaction(transactionId: unknown): PromiseLike<any>;
	update(id: unknown, data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	topUpsOfUser(userId: unknown): PromiseLike<any[]>;
	totalsOfUser(
		userId: unknown,
		domain: string
	): PromiseLike<{
		purchase: number;
		commission: number;
		wallet: number;
		bonus: number;
	}>;
	pageOfHistory(
		options: { domain: string; userId?: unknown; title?: string; search?: any },
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	pageOfManual(
		domain: string,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	nextSerial(category: string, scope?: SerialScope): PromiseLike<string>;
}

const mongoWalletHistoryRepository: WalletHistoryRepository = {
	create: async (data: object) => {
		const doc = new WalletHistory(data);
		await doc.save(inSession());
		return doc;
	},
	/** The entries with these ids (the ones a held transfer is made of). */
	findByIds: (ids: unknown) =>
		WalletHistory.find({ _id: { $in: ids } }, null, inSession()),
	/** The referral bonuses already paid to `referee` for bringing `user` (the agent's limit counts them). */
	findReferralPayments: (user: unknown, referee: unknown) =>
		WalletHistory.find(
			{
				"data.user": String(user),
				"data.referee": String(referee),
				title: "referral",
			},
			null,
			inSession()
		),
	/** The entry whose provider data holds this reference (a virtual account's, Flutterwave's, a card's). */
	findByData: (
		key: "transactionReference" | "flw_ref" | "reference",
		value: unknown
	) => WalletHistory.findOne({ [`data.${key}`]: value }, null, inSession()),
	findById: (id: unknown) => WalletHistory.findById(id, null, inSession()),
	/** The wallet entry made for this Flutterwave payment reference, if any. */
	findByFlutterwaveRef: (flwRef: unknown) =>
		WalletHistory.findOne({ "data.flw_ref": flwRef }, null, inSession()),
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
	/**
	 * What the person has spent on purchases (debits to the wallet that were not wallet transfers), and received
	 * as commission, wallet top-ups and bonus (credits), in one domain ("live" or "test").
	 */
	totalsOfUser: async (userId: unknown, domain: string) => {
		const sum = async (query: object) =>
			(await WalletHistory.find({ user: userId, domain, ...query })).reduce(
				(total: number, item: any) => total + item?.amount,
				0
			);
		const [purchase, commission, wallet, bonus] = await Promise.all([
			sum({ type: "debit", title: "wallet", usage: { $nin: ["wallet"] } }),
			sum({ type: "credit", title: "commission" }),
			sum({ type: "credit", title: "wallet" }),
			sum({ type: "credit", title: "bonus" }),
		]);
		return { purchase, commission, wallet, bonus };
	},
	/**
	 * One page of the wallet's entries in a domain, newest first, with the transaction and the person, and how many
	 * there are. `userId` and `title` ("commission", "bonus", "wallet", "referral") narrow it; `search` is a word
	 * found in the item id or description, or (when it is a number) an amount, a balance or a usage.
	 */
	pageOfHistory: async (
		options: {
			domain: string;
			userId?: unknown;
			title?: string;
			search?: any;
		},
		requestQuery: Record<string, unknown> | undefined
	) => {
		let find: any = { domain: options.domain };
		if (options.userId) find.user = options.userId;
		if (options.title) find.title = options.title;
		const { search } = options;
		if (search) {
			let any: any[] = [
				{ item_id: { $regex: search, $options: "i" } },
				{ description: { $regex: search, $options: "i" } },
			];
			if (!isNaN(search))
				any = [
					...any,
					{ prevBalance: search },
					{ balance: search },
					{ usage: search },
					{ amount: search },
				];
			find = { ...find, $or: any };
		}
		const data = await paged(
			WalletHistory.find(find),
			requestQuery,
			"-createdAt"
		)
			.populate("transaction")
			.populate("user", "firstName lastName email telephone");
		return { data, total: await WalletHistory.countDocuments(find) };
	},
	/** One page of manual wallet entries in a domain, with the person and their wallet id, and how many there are. */
	pageOfManual: async (
		domain: string,
		requestQuery: Record<string, unknown> | undefined
	) => {
		const find = { case: "manual", domain };
		const data = await paged(
			WalletHistory.find(find),
			requestQuery,
			"-createdAt"
		)
			.populate("transaction")
			.populate({
				path: "user",
				select: "firstName lastName email telephone wallet",
				populate: { path: "wallet", select: "wallet_id" },
			});
		return { data, total: await WalletHistory.countDocuments(find) };
	},
	nextSerial: (category: string, scope?: SerialScope) =>
		nextSerialNo(WalletHistory as any, category, scope),
};

export const walletHistoryRepository: WalletHistoryRepository = byStore({
	mongo: mongoWalletHistoryRepository,
	postgres: postgresWalletHistoryRepository,
});

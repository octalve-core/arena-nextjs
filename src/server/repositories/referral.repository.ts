import ReferralModel from "../models/referral.model";
import { paged } from "./paging";
import { byStore } from "../lib/data-store";
import { postgresReferralRepository } from "./postgres/referral";

/** What the referral repository does, whichever database answers (tests/contracts/referral-bonus-repository.contract.ts). */
export interface ReferralRepository {
	page(
		referee: unknown,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	create(user: unknown, referee: unknown): PromiseLike<any>;
	findByUser(userId: unknown): PromiseLike<any>;
}

const mongoReferral: ReferralRepository = {
	/** One page of referrals (of `referee` only, or everyone's), with both people's names, and how many there are. */
	page: async (
		referee: unknown,
		requestQuery: Record<string, unknown> | undefined
	) => {
		const find: any = referee ? { referee } : {};
		const data = await paged(
			ReferralModel.find(find),
			requestQuery,
			"-createdAt"
		).populate("user referee", "firstName lastName email telephone");
		return { data, total: await ReferralModel.countDocuments(find) };
	},
	/** Records that `referee` brought `user` in. */
	create: async (user: unknown, referee: unknown) => {
		const referral = new ReferralModel({ user, referee });
		await referral.save();
		return referral;
	},
	/** The referral record of a user who was referred by someone (null when nobody referred them). */
	findByUser: (userId: unknown) => ReferralModel.findOne({ user: userId }),
};

export const referralRepository: ReferralRepository = byStore({
	mongo: mongoReferral,
	postgres: postgresReferralRepository,
});

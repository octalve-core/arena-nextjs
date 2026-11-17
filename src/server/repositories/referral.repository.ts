import ReferralModel from "../models/referral.model";

export const referralRepository = {
	/** Records that `referee` brought `user` in. */
	create: async (user: unknown, referee: unknown) => {
		const referral = new ReferralModel({ user, referee });
		await referral.save();
		return referral;
	},
	/** The referral record of a user who was referred by someone (null when nobody referred them). */
	findByUser: (userId: unknown) => ReferralModel.findOne({ user: userId }),
};

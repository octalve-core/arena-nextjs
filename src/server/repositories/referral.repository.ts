import ReferralModel from "../models/referral.model";

export const referralRepository = {
	/** The referral record of a user who was referred by someone (null when nobody referred them). */
	findByUser: (userId: unknown) => ReferralModel.findOne({ user: userId }),
};

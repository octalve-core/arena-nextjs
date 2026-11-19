import SetupLock from "../models/setup-lock.model";

/**
 * The one record that says first-run setup is under way or finished (ADR 0012). Whoever's `claim` creates it owns
 * the setup; a concurrent second request finds it there and is refused.
 */
export const setupLockRepository = {
	/** Takes the lock. True only for the one caller that created it. */
	claim: async (id: string) => {
		const result = await SetupLock.updateOne(
			{ _id: id },
			{ $setOnInsert: { createdAt: new Date() } },
			{ upsert: true }
		);
		return !!result.upsertedCount;
	},
	release: (id: string) => SetupLock.deleteOne({ _id: id }),
};

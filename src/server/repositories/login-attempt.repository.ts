import LoginModel from "../models/login.model";

/** Failed-login counting and the temporary suspension that follows too many attempts. */
export const loginAttemptRepository = {
	findByUser: (userId: unknown) => LoginModel.findOne({ user: userId }),
	/** The first failed attempt of a person who has none recorded yet. */
	create: async (userId: unknown) => {
		const doc = new LoginModel({ user: userId, userPath: "User", attempt: 1 });
		await doc.save();
		return doc;
	},
	/** One more failed attempt (a single increment: two wrong passwords at the same moment both count). */
	bumpAttempt: (id: unknown) =>
		LoginModel.findByIdAndUpdate(id, { $inc: { attempt: 1 } }, { new: true }),
	/** Suspends the account until `until`. */
	suspend: (id: unknown, until: Date) =>
		LoginModel.findByIdAndUpdate(
			id,
			{ status: false, statusText: "suspended", duration: until },
			{ new: true }
		),
	/** Forgets the person's login record altogether (the agent's "reset login": the count and any suspension go). */
	removeForUser: (userId: unknown) => LoginModel.deleteMany({ user: userId }),
	/** A successful login: the failed attempts so far are forgotten. */
	clearAttempts: (userId: unknown) =>
		LoginModel.findOneAndUpdate(
			{ user: userId },
			{ attempt: 0 },
			{ new: true }
		),
	/** Ends a suspension that has run out: attempts back to zero, active again, one more suspension counted. */
	reactivate: (id: unknown, noOfSuspension: number) =>
		LoginModel.findByIdAndUpdate(
			id,
			{
				attempt: 0,
				status: true,
				statusText: "active",
				duration: null,
				no_of_suspension: noOfSuspension + 1,
			},
			{ new: true }
		),
};

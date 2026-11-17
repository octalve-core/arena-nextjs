import LoginModel from "../models/login.model";
import { inSession } from "../lib/transaction";

/** Failed-login counting and the temporary suspension that follows too many attempts. */
export const loginAttemptRepository = {
	findByUser: (userId: unknown) =>
		LoginModel.findOne({ user: userId }, null, inSession()),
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
			inSession({ new: true })
		),
};

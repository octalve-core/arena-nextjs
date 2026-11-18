import ActivityModel from "../models/activity.model";
import { inSession } from "../lib/transaction";

/** The record of who did what (sign-ins, password changes, an agent suspending an account ...). */
export const activityRepository = {
	record: async (data: object) => {
		const doc = new ActivityModel(data);
		await doc.save(inSession());
		return doc;
	},
};

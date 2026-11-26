import ActivityModel from "../models/activity.model";

/** The record of who did what (sign-ins, password changes, an agent suspending an account ...). */
export const activityRepository = {
	record: async (data: object) => {
		const doc = new ActivityModel(data);
		await doc.save();
		return doc;
	},
};

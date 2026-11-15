import NotificationModel from "../models/notification.model";

export const notificationRepository = {
	create: async (data: object) => {
		const doc = new NotificationModel(data);
		await doc.save();
		return doc;
	},
};

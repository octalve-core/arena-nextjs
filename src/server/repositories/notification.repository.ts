import NotificationModel from "../models/notification.model";
import { inSession } from "../lib/transaction";

export const notificationRepository = {
	create: async (data: object) => {
		const doc = new NotificationModel(data);
		await doc.save(inSession());
		return doc;
	},
};

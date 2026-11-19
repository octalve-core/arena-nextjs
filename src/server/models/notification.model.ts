import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const NotificationSchema = new mongoose.Schema(
	{
		user: { type: ObjectId, ref: "User" },
		recipients: {
			type: [
				{
					type: ObjectId,
					ref: "User",
				},
			],
		},
		message: { type: String, required: true },
		id: { type: String, default: "" },
		isRead: {
			type: [
				{
					type: ObjectId,
				},
			],
		},
		isDeliveredTo: {
			type: [
				{
					type: ObjectId,
				},
			],
		},
		isNotifiedTo: {
			type: [
				{
					type: ObjectId,
				},
			],
		},
		priority: { type: Boolean, default: false },
		// an agent sent it, by hand or as the agent's own decision (ISS-0048): the agent's per-person list shows only these
		fromAdmin: { type: Boolean, default: false },
		type: { type: String, default: "notification" },
		title: { type: String, default: "notification" },
		domain: { type: String, default: "live" },
		channel: { type: String, default: "auth" },
	},
	{ timestamps: true }
);

export default (mongoose.models.Notification as mongoose.Model<any>) ||
	mongoose.model("Notification", NotificationSchema);

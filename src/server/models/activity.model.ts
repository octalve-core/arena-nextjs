import mongoose from "mongoose";

const { ObjectId } = mongoose.Types;

const ActivitySchema = new mongoose.Schema(
	{
		user: {
			type: ObjectId,
			ref: "User",
		},
		message: {
			type: String,
			required: true,
		},
		domain: { type: String, default: "live" },
		reference: { type: ObjectId, refPath: "IdPath" },
		IdPath: { type: String, default: "DataPlan" },
		title: { type: String, default: "" },
		deviceProperties: { type: Object, default: null },
		data: { type: Object, default: null },
		isAdmin: { type: Boolean, default: true },
	},
	{ timestamps: true }
);

export default (mongoose.models.Activity as mongoose.Model<any>) ||
	mongoose.model("Activity", ActivitySchema);

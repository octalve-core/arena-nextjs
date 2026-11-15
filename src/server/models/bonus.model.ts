import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const BonusSchema = new mongoose.Schema(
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
		title: { type: String, required: true },
		amount: { type: Number, required: true },
		description: { type: String, default: "" },
		domain: { type: String, default: "live" },
		channel: { type: String, default: "auth" },
		category: { type: String, default: "all" },
		deviceProperties: { type: Object, default: null },
	},
	{ timestamps: true }
);

export default (mongoose.models.Bonus as mongoose.Model<any>) ||
	mongoose.model("Bonus", BonusSchema);

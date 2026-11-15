import mongoose from "mongoose";
const { ObjectId } = mongoose.Schema.Types;

const PendingHistorySchema = new mongoose.Schema(
	{
		amount: { type: Number, default: 0 },
		data: { type: Object, required: true },
		user: { type: ObjectId, ref: "User" },
		status: { type: Boolean, default: false },
		statusText: { type: String, default: "pending" },
		domain: { type: String, default: "live" },
		type: { type: String, default: "virtual" },
		provider: { type: String, default: "paystack" },
		action: { type: String, default: "approved" },
		wallet: { type: ObjectId, ref: "History" },
		wallet2: { type: ObjectId, ref: "History" },
	},
	{ timestamps: true }
);

export default (mongoose.models.PendingHistory as mongoose.Model<any>) ||
	mongoose.model("PendingHistory", PendingHistorySchema);

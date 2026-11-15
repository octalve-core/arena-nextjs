import mongoose from "mongoose";
const { ObjectId } = mongoose.Schema.Types;

const HistorySchema = new mongoose.Schema(
	{
		type: { type: String, default: "debit" },
		prevBalance: { type: Number, default: 0 },
		balance: { type: Number, default: 0 },
		amount: { type: Number, default: 0 },
		data: { type: Object, default: null },
		deviceProperties: { type: Object, default: null },
		item_id: { type: String, default: "" },
		transaction: { type: ObjectId, refPath: "transPath" },
		transPath: { type: String, default: "Transaction" },
		user: { type: ObjectId, ref: "User" },
		usage: { type: String, default: "wallet" },
		description: { type: String, default: "fund" },
		title: { type: String, default: "wallet" },
		case: { type: String, default: "auto" },
		domain: { type: String, default: "live" },
		channel: { type: String, default: "auth" },
		status: { type: Boolean, default: true },
		statusText: { type: String, default: "funded" },
	},
	{ timestamps: true }
);

export default (mongoose.models.History as mongoose.Model<any>) ||
	mongoose.model("History", HistorySchema);

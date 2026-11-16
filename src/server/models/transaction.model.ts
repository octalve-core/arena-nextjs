import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const TransactionSchema = new mongoose.Schema(
	{
		user: { type: ObjectId, ref: "User" },
		item_id: { type: String, default: "" },
		description: { type: String, default: "" },
		provider: { type: String, default: "" },
		transactionType: { type: String, default: "" },
		deviceProperties: { type: Object, default: null },
		type: { type: String, default: "transaction" },
		reference: { type: String, required: true },
		statusText: { type: String, default: "pending", trim: true },
		status: {
			type: Boolean,
			default: true,
		},
		// is the person's money taken (see lib/transaction-money.ts)? absent on older transactions: they follow `status`
		charged: { type: Boolean },
		properties: { type: Object, default: null },
		amount: { type: Number, required: true },
		domain: { type: String, default: "live" },
		channel: { type: String, default: "auth" },
		profit: { type: Number, default: 0 },
		prevBalance: { type: Number, default: 0 },
		balance: { type: Number, default: 0 },
		case: { type: String, default: "auto" },
		code: { type: Number, default: 200 },
	},
	{ timestamps: true }
);

export default (mongoose.models.Transaction as mongoose.Model<any>) ||
	mongoose.model("Transaction", TransactionSchema);

import mongoose from "mongoose";
import autopopulate from "mongoose-autopopulate";

mongoose.plugin(autopopulate);
const { ObjectId } = mongoose.Schema.Types;

const WebhookSchema = new mongoose.Schema(
	{
		user: { type: ObjectId, ref: "User" },
		transaction: { type: ObjectId, ref: "Transaction", autopopulate: true },
		attempt: { type: Number, default: 0 },
		response: { type: Object },
		code: { type: Number, default: null },
	},
	{ timestamps: true }
);

export default (mongoose.models.Webhook as mongoose.Model<any>) ||
	mongoose.model("Webhook", WebhookSchema);

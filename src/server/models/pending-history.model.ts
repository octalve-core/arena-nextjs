import mongoose from "mongoose";
const { ObjectId } = mongoose.Schema.Types;

const PendingHistorySchema = new mongoose.Schema(
	{
		amount: { type: Number, default: 0 },
		data: { type: Object, required: true },
		user: { type: ObjectId, ref: "User" },
		status: { type: Boolean, default: false },
		statusText: { type: String, default: "pending" },
		// who a withdrawal was sent to (`reciever_name`, `bank_name`, `account_number`, `bank_code`): written by the
		// withdrawal but dropped by this schema until ISS-0046
		banks: { type: Object },
		domain: { type: String, default: "live" },
		type: { type: String, default: "virtual" },
		provider: { type: String, default: "paystack" },
		action: { type: String, default: "approved" },
		wallet: { type: ObjectId, ref: "History" },
		wallet2: { type: ObjectId, ref: "History" },
		/** `<provider>:<the provider's reference>` on a funding a provider told us about: the idempotency key (ISS-0041) */
		fundingKey: { type: String },
	},
	{ timestamps: true }
);
// One funding per provider reference, however many times the provider delivers it and however many at once.
// Partial: records without the key (everything older, transfers, manual fundings) are not indexed.
PendingHistorySchema.index(
	{ fundingKey: 1 },
	{ unique: true, partialFilterExpression: { fundingKey: { $type: "string" } } }
);

export default (mongoose.models.PendingHistory as mongoose.Model<any>) ||
	mongoose.model("PendingHistory", PendingHistorySchema);

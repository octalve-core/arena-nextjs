import mongoose from "mongoose";
const { ObjectId } = mongoose.Schema.Types;

const AirtimeConverterSchema = new mongoose.Schema(
	{
		reference: { type: String, required: true },
		item_id: { type: String, unique: true, required: true },
		network: { type: String, required: true },
		bank_name: { type: String },
		account_number: { type: String },
		amount: { type: Number, required: true },
		returnAmount: { type: Number, required: true },
		account_name: { type: String },
		statusText: { type: String, default: "pending" },
		status: { type: Boolean, default: false },
		reason: { type: String, default: "" },
		number_sent_to: { type: String, default: "" },
		credit_mode: { type: String, default: "bank" },
		user: {
			type: ObjectId,
			ref: "User",
		},
		domain: { type: String, default: "live" },
		channel: { type: String, default: "auth" },
	},
	{ timestamps: true }
);

export default (mongoose.models.AirtimeConverter as mongoose.Model<any>) ||
	mongoose.model("AirtimeConverter", AirtimeConverterSchema);

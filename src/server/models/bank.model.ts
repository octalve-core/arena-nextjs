import mongoose from "mongoose";
import slug from "mongoose-slug-updater";

mongoose.plugin(slug);
const { ObjectId } = mongoose.Schema.Types;

const BankSchema = new mongoose.Schema(
	{
		slug: {
			type: String,
			unique: true,
			slugPaddingSize: 7,
			slug: ["account_name", "bank_code"],
		},
		account_number: {
			type: String,
			required: true,
			trim: true,
		},
		account_name: {
			type: String,
			required: true,
			trim: true,
		},
		bank_name: {
			type: String,
			required: true,
			trim: true,
		},
		bank_code: {
			type: String,
			required: true,
			trim: true,
		},
		user: {
			type: ObjectId,
			refPath: "User",
		},
		domain: { type: String, default: "live" },
	},
	{ timestamps: true }
);

export default (mongoose.models.Bank as mongoose.Model<any>) ||
	mongoose.model("Bank", BankSchema);

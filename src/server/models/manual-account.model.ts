import mongoose from "mongoose";
import slug from "mongoose-slug-updater";

mongoose.plugin(slug);
const { ObjectId } = mongoose.Schema.Types;

const ManualBankSchema = new mongoose.Schema(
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
			ref: "User",
		},
		domain: { type: String, default: "live" },
	},
	{ timestamps: true }
);

export default (mongoose.models.ManualBank as mongoose.Model<any>) ||
	mongoose.model("ManualBank", ManualBankSchema);

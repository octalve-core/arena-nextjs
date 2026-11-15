import mongoose from "mongoose";
import slug from "mongoose-slug-updater";

mongoose.plugin(slug);
const { ObjectId } = mongoose.Schema.Types;

const WalletSchema = new mongoose.Schema(
	{
		slug: {
			type: String,
			unique: true,
			slugPaddingSize: 7,
			slug: ["wallet_id", "available_amount"],
		},
		wallet_id: {
			type: String,
			required: true,
			trim: true,
			unique: true,
		},
		external_cebiz: {
			type: String,
			trim: true,
			default: "",
		},
		user: {
			type: ObjectId,
			ref: "User",
			unique: true,
		},
		bonus: {
			type: Number,
			default: 0,
		},
		referral: {
			type: Number,
			default: 0,
		},
		commission: {
			type: Number,
			default: 0,
		},
		available: {
			type: Number,
			default: 0,
		},
		test_bonus: {
			type: Number,
			default: 0,
		},
		test_referral: {
			type: Number,
			default: 0,
		},
		test_commission: {
			type: Number,
			default: 0,
		},
		test_available: {
			type: Number,
			default: 0,
		},
		statusText: { type: String, default: "active", trim: true },
		status: { type: Boolean, default: true },
		wallet_pin: { type: String, default: "" },
		monnifyAccount: { type: Object, default: null },
	},
	{ timestamps: true }
);

export default (mongoose.models.Wallet as mongoose.Model<any>) ||
	mongoose.model("Wallet", WalletSchema);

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
		// Paystack's customer-identification result (`success` data, or the `failed` data with its reason): it was
		// written by the webhook but dropped by this schema until ISS-0046
		customeridentification: { type: Object },
	},
	{ timestamps: true }
);

/**
 * Defence in depth (ISS-0050): a wallet reached through a populate (an agent's customer list) must not carry the
 * hash of the transaction PIN: a 4-digit PIN is recovered from its hash in moments. The JSON says only whether a
 * PIN is set, which is also what the wallet endpoints answer for the person's own wallet. PIN checks read
 * `doc.wallet_pin` from the document, never from its JSON.
 */
WalletSchema.set("toJSON", {
	transform: (_doc, ret) => {
		if ("wallet_pin" in ret) ret.wallet_pin = !!ret.wallet_pin;
		return ret;
	},
});

export default (mongoose.models.Wallet as mongoose.Model<any>) ||
	mongoose.model("Wallet", WalletSchema);

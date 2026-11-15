import mongoose from "mongoose";

const UsecaseSchema = new mongoose.Schema(
	{
		registration: {
			type: String,
			default: "enable",
		},
		otpRegistration: {
			type: String,
			default: "enable",
		},
		transferFund: {
			type: String,
			default: "enable",
		},
		autoFund: {
			type: String,
			default: "enable",
		},
		fundWallet: {
			type: String,
			default: "enable",
		},
		fundWalletPaystack: {
			type: String,
			default: "enable",
		},
		fundWalletFlutterwave: {
			type: String,
			default: "disable",
		},
		fundWalletMonnify: {
			type: String,
			default: "enable",
		},
		fundWalletMonnifyCard: {
			type: String,
			default: "enable",
		},
		fundWalletCebiz: {
			type: String,
			default: "enable",
		},
		airtime: {
			type: String,
			default: "enable",
		},
		electricity: {
			type: String,
			default: "enable",
		},
		education: {
			type: String,
			default: "enable",
		},
		cables: {
			type: String,
			default: "enable",
		},
		data: {
			type: String,
			default: "enable",
		},
		airtimeMini: {
			type: Number,
			default: 100,
		},
		airtimeMax: {
			type: Number,
			default: 5000,
		},
		airtimeToCash: {
			type: String,
			default: "enable",
		},
		airtimeToCashMini: {
			type: Number,
			default: 100,
		},
		airtimeToCashMax: {
			type: Number,
			default: 5000,
		},
		cardFundingMini: {
			type: Number,
			default: 100,
		},
		cardFundingMax: {
			type: Number,
			default: 5000,
		},
		resellerUpgrade: {
			type: String,
			default: "enable",
		},
		resellerUpgradeFee: {
			type: Number,
			default: 1000,
		},
		topuserUpgrade: {
			type: String,
			default: "enable",
		},
		topuserUpgradeFee: {
			type: Number,
			default: 1000,
		},
		referralBonus: {
			type: Number,
			default: 0,
		},
		mtnSme: {
			type: String,
			default: "enable",
		},
		mtnSme2: {
			type: String,
			default: "enable",
		},
		mtnDg: {
			type: String,
			default: "enable",
		},
		mtnCg: {
			type: String,
			default: "enable",
		},
		airtelDg: {
			type: String,
			default: "enable",
		},
		airtelCg: {
			type: String,
			default: "enable",
		},
		airtelSme: {
			type: String,
			default: "enable",
		},
		gloNormal: {
			type: String,
			default: "enable",
		},
		gloCg: {
			type: String,
			default: "enable",
		},
		gloDg: {
			type: String,
			default: "enable",
		},
		gloSme: {
			type: String,
			default: "enable",
		},
		mobile9Normal: {
			type: String,
			default: "enable",
		},
		mobile9CG: {
			type: String,
			default: "enable",
		},
		mobile9DG: {
			type: String,
			default: "enable",
		},
		mobile9Sme: {
			type: String,
			default: "enable",
		},
		// @ts-expect-error LEGACY BUG: duplicate key, only the last one takes effect (see docs/issues)
		referralBonus: {
			type: String,
			default: "enable",
		},
		referralBonusType: {
			type: String,
			default: "wallet",
		},
		referralBonusFixed: {
			type: String,
			default: "fixed",
		},
		referralBonusValue: {
			type: Number,
			default: 1,
		},
		referralBonusLimit: {
			type: Number,
			default: 1,
		},
		referralCommission: {
			type: Number,
			default: 10,
		},
	},
	{ timestamps: true }
);

export default (mongoose.models.Usecase as mongoose.Model<any>) ||
	mongoose.model("Usecase", UsecaseSchema);

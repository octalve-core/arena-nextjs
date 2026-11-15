import mongoose from "mongoose";

const SettingsSchema = new mongoose.Schema(
	{
		minimumDeposit: {
			type: Number,
			default: 3000,
		},
		mtnCommission: {
			type: Number,
			default: 2.0,
		},
		gloCommission: {
			type: Number,
			default: 3.0,
		},
		airtelCommission: {
			type: Number,
			default: 2.0,
		},
		mobile9Commission: {
			type: Number,
			default: 3.0,
		},
		mtnCardCommission: {
			type: Number,
			default: 2.0,
		},
		gloCardCommission: {
			type: Number,
			default: 3.0,
		},
		airtelCardCommission: {
			type: Number,
			default: 2.0,
		},
		mobile9CardCommission: {
			type: Number,
			default: 3.0,
		},
		cablesCommission: {
			type: Number,
			default: 0.5,
		},
		electricityCommission: {
			type: Number,
			default: 0.5,
		},
		educationCommission: {
			type: Number,
			default: 1,
		},
		airtimeToCashCommission: {
			type: Number,
			default: 80,
		},
	},
	{ timestamps: true }
);

export default (mongoose.models.Settings as mongoose.Model<any>) ||
	mongoose.model("Settings", SettingsSchema);

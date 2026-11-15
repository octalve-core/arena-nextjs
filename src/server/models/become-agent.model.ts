import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const BecomeAgentSchema = new mongoose.Schema(
	{
		user: {
			type: ObjectId,
			required: true,
			ref: "User",
		},
		businessName: {
			type: String,
			required: true,
			trim: true,
		},
		stateOfResidence: {
			type: String,
			required: true,
			trim: true,
		},
		ninNumber: {
			type: String,
			trim: true,
		},
		dateOfBirth: {
			type: String,
			trim: true,
		},
		privilege: {
			type: String,
			required: true,
			trim: true,
		},
		reason: {
			type: String,
			trim: true,
		},
		websiteURL: {
			type: String,
			trim: true,
		},
		status: {
			type: Boolean,
			default: false,
		},
		statusText: {
			type: String,
			default: "pending",
		},
	},
	{ timestamps: true }
);

export default (mongoose.models.BecomeAgent as mongoose.Model<any>) ||
	mongoose.model("BecomeAgent", BecomeAgentSchema);

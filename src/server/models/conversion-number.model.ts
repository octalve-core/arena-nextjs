import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const ConversionNumberSchema = new mongoose.Schema(
	{
		telephone: {
			type: String,
			required: true,
			trim: true,
		},
		percentage: {
			type: String,
			required: true,
			trim: true,
		},
		network: {
			type: String,
			required: true,
			trim: true,
			unique: true,
		},
		user: {
			type: ObjectId,
			ref: "User",
		},
		domain: { type: String, default: "live" },
	},
	{ timestamps: true }
);

export default (mongoose.models.ConversionNumber as mongoose.Model<any>) ||
	mongoose.model("ConversionNumber", ConversionNumberSchema);

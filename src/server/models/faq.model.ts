import mongoose from "mongoose";

const FaqSchema = new mongoose.Schema(
	{
		details: {
			type: String,
			required: true,
			trim: true,
		},
		summary: {
			type: String,
			required: true,
			trim: true,
		},
	},
	{ timestamps: true }
);

export default (mongoose.models.Faq as mongoose.Model<any>) ||
	mongoose.model("Faq", FaqSchema);

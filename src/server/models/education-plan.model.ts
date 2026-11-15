import mongoose from "mongoose";
import autopopulate from "mongoose-autopopulate";

mongoose.plugin(autopopulate);
const { ObjectId } = mongoose.Types;

const EducationPlanSchema = new mongoose.Schema(
	{
		type: { type: String, required: true },
		price: { type: String, required: true },
		resellerPrice: { type: String, default: "" },
		topuserPrice: { type: String, default: "" },
		domain: { type: String, default: "live" },
		enabler: { type: String, default: "enable" },
		image: {
			type: ObjectId,
			ref: "Content",
			autopopulate: { select: "url type format name" },
		},
	},
	{ timestamps: true }
);

export default (mongoose.models.EducationPlan as mongoose.Model<any>) ||
	mongoose.model("EducationPlan", EducationPlanSchema);

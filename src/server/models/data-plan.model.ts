import mongoose from "mongoose";

const DataPlanSchema = new mongoose.Schema(
	{
		planId: { type: String, required: true },
		price: { type: String, required: true },
		reseller_price: { type: String, default: "" },
		topuser_price: { type: String, default: "" },
		network: { type: String, required: true },
		domain: { type: String, default: "live" },
		enabler: { type: String, default: "enable" },
	},
	{ timestamps: true }
);

export default (mongoose.models.DataPlan as mongoose.Model<any>) ||
	mongoose.model("DataPlan", DataPlanSchema);

import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const EducationPinSchema = new mongoose.Schema(
	{
		type: { type: String, required: true },
		// @ts-expect-error LEGACY BUG: duplicate key, only the last one takes effect (see docs/issues)
		type: { type: ObjectId, ref: "EducationPlan" },
		boughtBy: { type: ObjectId, ref: "User" },
		pin: { type: String, required: true },
		domain: { type: String, default: "live" },
		isBought: { type: Boolean, default: false },
	},
	{ timestamps: true }
);

export default (mongoose.models.EducationPin as mongoose.Model<any>) ||
	mongoose.model("EducationPin", EducationPinSchema);

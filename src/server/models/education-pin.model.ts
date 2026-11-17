import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const EducationPinSchema = new mongoose.Schema(
	{
		// the plan this pin belongs to (an earlier `type: String` definition was silently overridden by this one)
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

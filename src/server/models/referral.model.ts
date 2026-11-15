import mongoose from "mongoose";
const { ObjectId } = mongoose.Schema.Types;

const ReferralSchema = new mongoose.Schema(
	{
		user: {
			type: ObjectId,
			ref: "User",
			unique: true,
		},
		referee: {
			type: ObjectId,
			ref: "User",
		},
	},
	{ timestamps: true }
);

export default (mongoose.models.Referral as mongoose.Model<any>) ||
	mongoose.model("Referral", ReferralSchema);

import mongoose from "mongoose";

const JwtTokenSchema = new mongoose.Schema(
	{
		user: {
			type: String,
			required: true,
		},
		token: {
			type: String,
			required: true,
		},
		domain: { type: String, default: "live" },
		channel: { type: String, default: "auth" },
	},
	{ timestamps: true }
);

export default (mongoose.models.JwtToken as mongoose.Model<any>) ||
	mongoose.model("JwtToken", JwtTokenSchema);

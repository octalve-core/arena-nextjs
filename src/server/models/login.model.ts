import mongoose from "mongoose";
const { ObjectId } = mongoose.Schema.Types;

const LoginSchema = new mongoose.Schema(
	{
		user: {
			type: ObjectId,
			refPath: "userPath",
			unique: true,
		},
		userPath: { type: String, default: "User" },
		attempt: { type: Number, default: 0 },
		statusText: { type: String, default: "active" },
		status: { type: Boolean, default: true },
		duration: { type: Date },
		no_of_suspension: { type: Number, default: 0 },
	},
	{ timestamps: true }
);

export default (mongoose.models.Login as mongoose.Model<any>) ||
	mongoose.model("Login", LoginSchema);

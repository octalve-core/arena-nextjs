import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const ApiKeySchema = new mongoose.Schema(
	{
		user: {
			type: ObjectId,
			required: true,
			ref: "User",
			unique: true,
		},
		test_key: {
			type: String,
			required: true,
			unique: true,
			trim: true,
		},
		live_key: {
			type: String,
			required: true,
			unique: true,
			trim: true,
		},
		webhook: { type: String },
	},
	{ timestamps: true }
);

export default (mongoose.models.ApiKey as mongoose.Model<any>) ||
	mongoose.model("ApiKey", ApiKeySchema);

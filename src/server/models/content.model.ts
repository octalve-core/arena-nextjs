import mongoose from "mongoose";
const { ObjectId } = mongoose.Schema.Types;

const ContentSchema = new mongoose.Schema(
	{
		name: { type: String, default: "" },
		type: { type: String, default: "image" },
		url: { type: String, required: true },
		id: { type: String, required: true },
		format: { type: String, default: "jpg" },
		user: {
			type: ObjectId,
			refPath: "User",
		},
		reference: { type: String },
	},
	{ timestamps: true }
);

export default (mongoose.models.Content as mongoose.Model<any>) ||
	mongoose.model("Content", ContentSchema);

import mongoose from "mongoose";
import slug from "mongoose-slug-updater";

mongoose.plugin(slug);

const ContactSchema = new mongoose.Schema(
	{
		slug: {
			type: String,
			unique: true,
			slugPaddingSize: 7,
			slug: "fullname",
		},
		fullname: {
			type: String,
			required: true,
			trim: true,
		},
		message: {
			type: String,
			required: true,
			trim: true,
		},
		email: {
			type: String,
			required: true,
			trim: true,
		},
	},
	{ timestamps: true }
);

export default (mongoose.models.Contact as mongoose.Model<any>) ||
	mongoose.model("Contact", ContactSchema);

import mongoose from "mongoose";
import slug from "mongoose-slug-updater";

mongoose.plugin(slug);
const { ObjectId } = mongoose.Schema.Types;

const CardSchema = new mongoose.Schema(
	{
		slug: {
			type: String,
			unique: true,
			slugPaddingSize: 7,
			slug: ["card_number", "brand"],
		},
		card_number: {
			type: String,
			required: true,
			trim: true,
		},
		card_expiry: {
			type: String,
			required: true,
			trim: true,
		},
		card_cvv: {
			type: String,
			required: true,
			trim: true,
		},
		user: {
			type: ObjectId,
			refPath: "User",
		},
		brand: { type: String, default: "Mastercard" },
		bank: { type: String, default: "" },
		domain: { type: String, default: "live" },
	},
	{ timestamps: true }
);

/** A saved card's security code is never part of its JSON (ISS-0050, defence in depth). */
CardSchema.set("toJSON", {
	transform: (_doc, ret) => {
		delete ret.card_cvv;
		return ret;
	},
});

export default (mongoose.models.Card as mongoose.Model<any>) ||
	mongoose.model("Card", CardSchema);

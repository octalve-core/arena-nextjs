import mongoose from "mongoose";
import slug from "mongoose-slug-updater";
import autopopulate from "mongoose-autopopulate";

mongoose.plugin(autopopulate);
mongoose.plugin(slug);
const { ObjectId } = mongoose.Schema.Types;

const UserSchema = new mongoose.Schema(
	{
		slug: {
			type: String,
			unique: true,
			slugPaddingSize: 7,
			slug: ["lastName", "firstName"],
		},
		referralCode: {
			type: String,
			default: "",
		},
		firstName: {
			type: String,
			required: true,
			trim: true,
		},
		lastName: {
			type: String,
			required: true,
			trim: true,
		},
		email: {
			unique: true,
			type: String,
			required: true,
			trim: true,
		},
		telephone: {
			type: String,
			required: true,
			trim: true,
			unique: true,
		},
		bvn: {
			type: String,
			// Every wallet holder gives a BVN, except the site's first agent (created by the setup wizard),
			// who has none to give. The unique index is unchanged, so at most one agent can lack one.
			required: function (this: any) {
				return this.privilege !== "agent";
			},
			trim: true,
			unique: true,
		},
		password: {
			type: String,
			required: true,
		},
		isEmailVerified: {
			type: Boolean,
			default: false,
		},
		isToReset: {
			type: Boolean,
			default: false,
		},
		lastVisited: {
			type: Date,
			default: Date.now(),
		},
		token: {
			type: String,
			default: "",
		},
		avatar: {
			type: ObjectId,
			ref: "Content",
			autopopulate: { select: "url type format" },
		},
		wallet: {
			type: ObjectId,
			ref: "Wallet",
		},
		privilege: {
			type: String,
			default: "user",
		},
		gender: {
			type: String,
			default: "",
		},
		organisation: {
			type: ObjectId,
			ref: "User",
		},
		isAdmin: { type: Boolean, default: false },
		isVerified: { type: Boolean, default: false },
		bio: { type: String, default: "", trim: true },
		case: { type: String, default: "otp", trim: true },
		statusText: { type: String, default: "pending", trim: true },
		status: {
			type: Boolean,
			default: false,
		},
	},
	{ timestamps: true }
);

/**
 * Defence in depth (ISS-0050): whatever query produced a user record, and however it reaches a response, the
 * password hash, the one-time code (`token`: e-mail confirmation and password reset) and the BVN are never part
 * of its JSON. The code that checks a password reads `doc.password` from the document itself, never from its
 * JSON, so sign-in, reset and change-password are unaffected. Every populate still names its fields
 * (`src/server/repositories`): this is the net under that, for the next populate someone writes without a list.
 */
UserSchema.set("toJSON", {
	transform: (_doc, ret) => {
		delete ret.password;
		delete ret.token;
		delete ret.bvn;
		return ret;
	},
});

export default (mongoose.models.User as mongoose.Model<any>) ||
	mongoose.model("User", UserSchema);

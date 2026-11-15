import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;
const { Mixed } = mongoose.Schema.Types;

const IdempotencyKeySchema = new mongoose.Schema(
	{
		user: { type: ObjectId, ref: "User", required: true },
		key: { type: String, required: true, trim: true },
		scope: { type: String, required: true, trim: true },
		requestHash: { type: String, required: true, trim: true },
		status: {
			type: String,
			enum: ["in_progress", "completed", "failed"],
			default: "in_progress",
		},
		responseStatus: { type: Number, default: null },
		responseBody: { type: Mixed, default: null },
		lastRunAt: { type: Date, default: Date.now },
	},
	{ timestamps: true }
);

IdempotencyKeySchema.index({ user: 1, key: 1, scope: 1 }, { unique: true });
IdempotencyKeySchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: 60 * 60 * 24 * 2 }
);

export default (mongoose.models.IdempotencyKey as mongoose.Model<any>) ||
	mongoose.model("IdempotencyKey", IdempotencyKeySchema);

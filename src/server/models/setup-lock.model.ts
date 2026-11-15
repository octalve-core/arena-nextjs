import mongoose from "mongoose";

// One document, `_id: "first-agent"`, inserted atomically by the first setup request. Whoever's upsert creates
// it owns the setup; a concurrent second request sees it exists and is refused. Released if setup fails.
const SetupLockSchema = new mongoose.Schema({
	_id: { type: String, required: true },
	createdAt: { type: Date, default: Date.now },
});

export default mongoose.models.SetupLock ||
	mongoose.model("SetupLock", SetupLockSchema);

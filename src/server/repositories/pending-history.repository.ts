import PendingHistoryModel from "../models/pending-history.model";

const DECIDED = ["approved", "declined"];

/** Fundings and transfers that wait for (or record) the agent's decision. */
export const pendingHistoryRepository = {
	create: async (data: object) => {
		const doc = new PendingHistoryModel(data);
		await doc.save();
		return doc;
	},
	findById: (id: unknown) => PendingHistoryModel.findById(id),
	remove: (id: unknown) => PendingHistoryModel.findByIdAndDelete(id),

	/**
	 * Records the agent's decision ONLY if nobody has decided yet, in one update. Returns the record as it was
	 * before (so the decision can be undone if the money cannot be moved), or null when it was already decided:
	 * two approvals at the same moment used to both pass the "already approved?" check and credit twice.
	 */
	decide: (id: unknown, action: "approved" | "declined") =>
		PendingHistoryModel.findOneAndUpdate(
			{ _id: id, action: { $nin: DECIDED } },
			{ action },
			{ new: false }
		),
	setAction: (id: unknown, action: string) =>
		PendingHistoryModel.findByIdAndUpdate(id, { action }, { new: true }),

	/** The record with the people and wallet histories it refers to, for showing to the agent. */
	findDetailed: (id: unknown) =>
		PendingHistoryModel.findById(id)
			.populate("user", "avatar lastName firstName email telephone")
			.populate("wallet wallet2")
			.populate({
				path: "wallet2",
				populate: {
					path: "user",
					select: "avatar lastName firstName email telephone",
				},
			}),
};

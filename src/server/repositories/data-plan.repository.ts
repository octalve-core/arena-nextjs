import DataPlanModel from "../models/data-plan.model";

export const dataPlanRepository = {
	/** The agent's own price entry for a provider plan. */
	findByNetworkAndPlan: (network: unknown, planId: unknown) =>
		DataPlanModel.findOne({ network, planId }),
	/** The agent's price list, newest first: all of it for the agent, only the plans that are switched on for anyone else. */
	listFor: (forAgent: boolean) =>
		DataPlanModel.find(forAgent ? {} : { enabler: "enable" }).sort(
			"-createdAt"
		),
	findById: (id: unknown) => DataPlanModel.findById(id),
	create: async (data: object) => {
		const doc = new DataPlanModel(data);
		await doc.save();
		return doc;
	},
	update: (id: unknown, patch: object) =>
		DataPlanModel.findByIdAndUpdate(id, patch, { new: true }),
	remove: (id: unknown) => DataPlanModel.findByIdAndDelete(id),
};

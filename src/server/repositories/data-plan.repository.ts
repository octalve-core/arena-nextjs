import DataPlanModel from "../models/data-plan.model";

export const dataPlanRepository = {
	/** The agent's own price entry for a provider plan. */
	findByNetworkAndPlan: (network: unknown, planId: unknown) =>
		DataPlanModel.findOne({ network, planId }),
};

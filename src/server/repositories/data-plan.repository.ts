import { postgresDataPlanRepository } from "./postgres/data-plan";

/** The agent's own price list for the provider's data plans. */
export interface DataPlanRepository {
	/** The agent's own price entry for a provider plan. */
	findByNetworkAndPlan(network: unknown, planId: unknown): PromiseLike<any>;
	/** The agent's price list, newest first: all of it for the agent, only the plans that are switched on for anyone else. */
	listFor(forAgent: boolean): PromiseLike<any[]>;
	findById(id: unknown): PromiseLike<any>;
	create(data: object): PromiseLike<any>;
	update(id: unknown, patch: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
}

export const dataPlanRepository: DataPlanRepository =
	postgresDataPlanRepository;

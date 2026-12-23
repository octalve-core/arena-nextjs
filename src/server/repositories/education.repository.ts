import { postgresEducationRepository } from "./postgres/education";

/** What the education repository does, whichever database answers. */
export interface EducationRepository {
	findPlan(id: unknown, domain: string): PromiseLike<any>;
	listPlans(trimmed: boolean): PromiseLike<any[]>;
	findPlanById(id: unknown): PromiseLike<any>;
	findPlanByType(type: unknown): PromiseLike<any>;
	createPlan(data: object): PromiseLike<any>;
	updatePlan(id: unknown, patch: object): PromiseLike<any>;
	removePlan(id: unknown): PromiseLike<any>;
	findUnsoldPins(planId: unknown, domain: string): PromiseLike<any[]>;
	markSold(pinIds: unknown[], userId: unknown): PromiseLike<number>;
}

export const educationRepository: EducationRepository =
	postgresEducationRepository;

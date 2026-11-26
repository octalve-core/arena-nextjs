import EducationPinModel from "../models/education-pin.model";
import EducationPlanModel from "../models/education-plan.model";
import { inSession } from "../lib/transaction";
import { byStore } from "../lib/data-store";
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

const mongoEducationRepository: EducationRepository = {
	findPlan: (id: unknown, domain: string) =>
		EducationPlanModel.findOne({ _id: id, domain }),
	/** Every plan, newest first; `trimmed` keeps only what the API channel shows. */
	listPlans: (trimmed: boolean) =>
		EducationPlanModel.find({})
			.sort("-createdAt")
			.select(trimmed ? "topuserPrice type price resellerPrice image" : ""),
	findPlanById: (id: unknown) => EducationPlanModel.findById(id),
	findPlanByType: (type: unknown) => EducationPlanModel.findOne({ type }),
	createPlan: async (data: object) => {
		const doc = new EducationPlanModel(data);
		await doc.save();
		return doc;
	},
	updatePlan: (id: unknown, patch: object) =>
		EducationPlanModel.findByIdAndUpdate(id, patch, { new: true }),
	removePlan: (id: unknown) => EducationPlanModel.findByIdAndDelete(id),
	/** The agent's stock of PINs for a plan that nobody has been given yet. */
	findUnsoldPins: (planId: unknown, domain: string) =>
		EducationPinModel.find({ type: planId, isBought: false, domain }),
	/**
	 * Marks these PINs as given to a person, only the ones still unsold, and returns how many it got. When that
	 * is fewer than asked for, somebody else took some in the meantime.
	 */
	markSold: async (pinIds: unknown[], userId: unknown) =>
		(
			await EducationPinModel.updateMany(
				{ _id: { $in: pinIds }, isBought: false },
				{ isBought: true, boughtBy: userId },
				inSession()
			)
		).modifiedCount,
};

export const educationRepository: EducationRepository = byStore({
	mongo: mongoEducationRepository,
	postgres: postgresEducationRepository,
});

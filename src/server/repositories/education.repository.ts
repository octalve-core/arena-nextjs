import EducationPinModel from "../models/education-pin.model";
import EducationPlanModel from "../models/education-plan.model";

export const educationRepository = {
	findPlan: (id: unknown, domain: string) =>
		EducationPlanModel.findOne({ _id: id, domain }),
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
				{ isBought: true, boughtBy: userId }
			)
		).modifiedCount,
	/** Puts PINs back in stock (undoing markSold). */
	markUnsold: (pinIds: unknown[], userId: unknown) =>
		EducationPinModel.updateMany(
			{ _id: { $in: pinIds }, boughtBy: userId },
			{ isBought: false, $unset: { boughtBy: 1 } }
		),
};

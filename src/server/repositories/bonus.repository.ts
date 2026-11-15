import BonusModel from "../models/bonus.model";

export const bonusRepository = {
	create: async (data: object) => {
		const doc = new BonusModel(data);
		await doc.save();
		return doc;
	},
};

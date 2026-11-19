import SettingsModel from "../models/settings.model";
import UseCaseModel from "../models/use-case.model";

/** The agent's feature switches and limits (use case), and commission settings. Both are single documents. */
export const configRepository = {
	useCase: async () => (await UseCaseModel.find())?.[0],
	/** The use case document, made with its defaults when none exists yet. */
	useCaseOrCreate: async () =>
		(await UseCaseModel.findOne()) ?? UseCaseModel.create({}),
	/**
	 * The use-case documents as a list (there is one). Some callers still take the list (`referralSystem`
	 * reads `usecase?.[0]`), so the funding code passes it on as it got it.
	 */
	useCases: () => UseCaseModel.find(),
	settings: async () => (await SettingsModel.find())?.[0],
	/** The commission settings as a list (there is one, or none yet). */
	settingsList: () => SettingsModel.find(),
	createSettings: async (data: object) => {
		const doc = new SettingsModel(data);
		await doc.save();
		return doc;
	},
	updateSettings: (id: unknown, patch: object) =>
		SettingsModel.findOneAndUpdate({ _id: id }, patch, { new: true }),
	findSettings: (id: unknown) => SettingsModel.findOne({ _id: id }),
	createUseCase: async (data: object) => {
		const doc = new UseCaseModel(data);
		await doc.save();
		return doc;
	},
	updateUseCase: (id: unknown, patch: object) =>
		UseCaseModel.findOneAndUpdate({ _id: id }, patch, { new: true }),
	findUseCase: (id: unknown) => UseCaseModel.findOne({ _id: id }),
};

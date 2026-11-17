import SettingsModel from "../models/settings.model";
import UseCaseModel from "../models/use-case.model";

/** The agent's feature switches and limits (use case), and commission settings. Both are single documents. */
export const configRepository = {
	useCase: async () => (await UseCaseModel.find())?.[0],
	/** The use case document, made with its defaults when none exists yet. */
	useCaseOrCreate: async () =>
		(await UseCaseModel.findOne()) ?? UseCaseModel.create({}),
	settings: async () => (await SettingsModel.find())?.[0],
};

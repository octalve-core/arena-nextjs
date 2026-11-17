import ManualAccountModel from "../models/manual-account.model";

/** Bank accounts the agent shows customers to pay into by hand. */
export const manualAccountRepository = {
	findByAccount: (bank_code: string, account_number: string) =>
		ManualAccountModel.findOne({ bank_code, account_number }),
	findById: (id: unknown) => ManualAccountModel.findById(id),
	list: () => ManualAccountModel.find(),
	/** Saves an account and returns the saved record. */
	create: async (data: object) => {
		const account = new ManualAccountModel(data);
		await account.save();
		return account;
	},
	remove: (id: unknown) => ManualAccountModel.findByIdAndDelete(id),
};

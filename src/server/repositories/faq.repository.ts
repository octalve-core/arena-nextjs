import FaqModel from "../models/faq.model";

/** The questions and answers shown on the help page. */
export const faqRepository = {
	list: () => FaqModel.find(),
	findById: (id: unknown) => FaqModel.findById(id),
	/** A new entry, not saved yet (the caller keeps it, so it can be removed if something goes wrong after the save). */
	build: (data: object) => new FaqModel(data),
	save: (doc: { save: () => Promise<unknown> }) => doc.save(),
	update: (id: unknown, patch: object) =>
		FaqModel.findByIdAndUpdate(id, patch, { new: true }),
	remove: (id: unknown) => FaqModel.findByIdAndDelete(id),
};

import ContactUsModel from "../models/contact.model";
import { paged } from "./paging";

/** The messages visitors send through the contact form. */
export const contactRepository = {
	create: async (data: {
		fullname: string;
		email: string;
		message: string;
	}) => {
		const doc = new ContactUsModel(data);
		await doc.save();
		return doc;
	},
	/** A page of messages, newest first, and how many there are in all. */
	page: async (requestQuery: Record<string, unknown> | undefined) => {
		const data = await paged(ContactUsModel.find(), requestQuery, "-createdAt");
		const total = await ContactUsModel.countDocuments({});
		return { data, total };
	},
};

import ContentModel from "../models/content.model";

/** Uploaded files (images, video) that other records point to: the record of where a file lives. */
export const contentRepository = {
	/** Saves a file record and returns its id. */
	create: async (data: object) => {
		const file = new ContentModel(data);
		await file.save();
		return file._id;
	},
	/** Says whose the file is (and what it belongs to). */
	assign: (id: unknown, ownerId: unknown) =>
		ContentModel.findByIdAndUpdate(
			id,
			{ reference: ownerId, user: ownerId },
			{ new: true }
		),
	/** Says what the file belongs to and who added it. */
	attach: (id: unknown, owner: { reference: unknown; user: unknown }) =>
		ContentModel.findByIdAndUpdate(id, owner, { new: true }),
	remove: (id: unknown) => ContentModel.findByIdAndDelete(id),
};

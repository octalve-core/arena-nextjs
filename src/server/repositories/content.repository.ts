import ContentModel from "../models/content.model";
import { byStore } from "../lib/data-store";
import { postgresContentRepository } from "./postgres/content";

/** What the content repository does, whichever database answers (tests/contracts/core-records.contract.ts). */
export interface ContentRepository {
	create(data: object): PromiseLike<unknown>;
	assign(id: unknown, ownerId: unknown): PromiseLike<any>;
	attach(
		id: unknown,
		owner: { reference: unknown; user: unknown }
	): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
}

/** Uploaded files (images, video) that other records point to: the record of where a file lives. */
const mongoContentRepository: ContentRepository = {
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

export const contentRepository: ContentRepository = byStore({
	mongo: mongoContentRepository,
	postgres: postgresContentRepository,
});

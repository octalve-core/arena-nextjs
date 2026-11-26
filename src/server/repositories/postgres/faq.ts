import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { plain, recordOf, writeColumns } from "./values";
import type { FaqRepository } from "../faq.repository";

const WRITES = {
	text: ["details", "summary"],
	trim: ["details", "summary"],
} as const;

export const postgresFaqRepository: FaqRepository = {
	list: async () =>
		(
			await exec().faq.findMany({
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
			})
		).map(row => recordOf(row)!),
	findById: async id => {
		const key = idOf(id);
		return key
			? recordOf(await exec().faq.findUnique({ where: { id: key } }))
			: null;
	},
	/** A new entry, not saved yet: it has its id already, so the caller can remove it if something after the save fails. */
	build: data => plain({ _id: newId(), ...(data as any) }),
	save: async (doc: any) => {
		const saved = recordOf(
			await exec().faq.create({
				data: { id: String(doc._id), ...writeColumns(doc, WRITES) } as any,
			})
		)!;
		Object.assign(doc, saved.toObject());
		return doc;
	},
	update: async (id, patch) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return recordOf(
				await exec().faq.update({
					where: { id: key },
					data: writeColumns(patch, WRITES),
				})
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return recordOf(await exec().faq.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
};

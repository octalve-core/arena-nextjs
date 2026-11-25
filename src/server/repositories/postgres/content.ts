import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { recordOf, writeColumns } from "./values";
import type { ContentRepository } from "../content.repository";

/**
 * The content repository on PostgreSQL (ADR 0015, stage 3): the record of where an uploaded file lives. `id` is the
 * file host's own id for it (Cloudinary's public id), kept in `asset_id`; the record's own id is `_id`.
 */
export const contentRecord = (row: any) =>
	recordOf(row, { userId: "user", assetId: "id" });

const WRITES = {
	text: ["name", "type", "url", "format", "reference"],
	ids: { user: "userId" },
} as const;

/** What a file belongs to is kept as text, whether it is given as an id or as the text of one. */
const owner = (value: unknown) => String(idOf(value) ?? value);

const columns = (data: Record<string, any>) => {
	const out = writeColumns(
		{
			...data,
			reference:
				data.reference === undefined || data.reference === null
					? data.reference
					: owner(data.reference),
		},
		WRITES
	);
	if (data.id !== undefined) {
		if (typeof data.id === "object" && data.id !== null)
			throw new TypeError('"id" must be text');
		out.assetId = String(data.id);
	}
	return out;
};

const update = async (id: unknown, data: Record<string, any>) => {
	const key = idOf(id);
	if (!key) return null;
	const set = columns(data);
	try {
		return contentRecord(
			await exec().content.update({ where: { id: key }, data: set })
		);
	} catch (error: any) {
		if (error?.code === "P2025") return null;
		throw error;
	}
};

export const postgresContentRepository: ContentRepository = {
	create: async data =>
		(
			await exec().content.create({
				data: { id: newId(), ...columns(data as any) } as any,
			})
		).id,
	assign: (id, ownerId) => update(id, { reference: ownerId, user: ownerId }),
	attach: (id, who) => update(id, who),
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return contentRecord(await exec().content.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
};

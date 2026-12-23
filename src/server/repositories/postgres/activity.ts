import { newId } from "../../lib/new-id";
import { exec } from "./exec";
import { recordOf, writeColumns } from "./values";
import type { ActivityRepository } from "../activity.repository";

const WRITES = {
	text: ["message", "domain", "IdPath", "title"],
	plain: ["isAdmin"],
	json: ["deviceProperties", "data"],
	ids: { user: "userId", reference: "referenceId" },
} as const;

/** The record of who did what: one row each, written once. */
export const postgresActivityRepository: ActivityRepository = {
	record: async (data: any) => {
		// `isAdmin` of a person who has no such field is "not said", not "no": the column's default applies
		const set = writeColumns(
			{ ...data, isAdmin: data?.isAdmin ?? undefined },
			WRITES
		);
		return recordOf(
			await exec().activity.create({
				data: { id: newId(), ...set } as any,
			}),
			{ userId: "user", referenceId: "reference" }
		)!;
	},
};

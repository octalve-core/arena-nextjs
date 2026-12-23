import { newId } from "../../lib/new-id";
import { exec } from "./exec";
import { orderBy, pageOf, recordOf, slugOf, writeColumns } from "./values";
import type { ContactRepository } from "../contact.repository";

const WRITES = {
	text: ["fullname", "email", "message"],
	trim: ["fullname", "email", "message"],
} as const;

export const postgresContactRepository: ContactRepository = {
	create: async data => {
		const set = writeColumns(data, WRITES);
		return recordOf(
			await exec().contact.create({
				data: { id: newId(), slug: slugOf(set.fullname), ...set } as any,
			})
		)!;
	},
	page: async requestQuery => {
		const { skip, take } = pageOf(requestQuery);
		const [data, total] = await Promise.all([
			exec().contact.findMany({
				orderBy: orderBy(requestQuery, "-createdAt", {
					createdAt: "createdAt",
					fullname: "fullname",
					email: "email",
				}) as any,
				skip,
				take,
			}),
			exec().contact.count(),
		]);
		return { data: data.map(row => recordOf(row)!), total };
	},
};

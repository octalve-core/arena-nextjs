import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { personWith, selectPeople, type PersonPath } from "./people";
import { recordOf, writeColumns } from "./values";
import type { BecomeAgentRepository } from "../become-agent.repository";

const PEOPLE: PersonPath[] = [
	"email",
	"lastName",
	"firstName",
	"avatar",
	"privilege",
];
const record = (row: any) => recordOf(row, { userId: "user" });
const detailed = { user: { select: selectPeople(PEOPLE) as any } };
const shown = (row: any) => ({
	...record(row)!,
	user: personWith(row.user, PEOPLE),
});

const WRITES = {
	text: [
		"businessName",
		"stateOfResidence",
		"ninNumber",
		"dateOfBirth",
		"privilege",
		"reason",
		"websiteURL",
		"statusText",
	],
	trim: [
		"businessName",
		"stateOfResidence",
		"ninNumber",
		"dateOfBirth",
		"privilege",
		"reason",
		"websiteURL",
	],
	plain: ["status"],
	ids: { user: "userId" },
} as const;

/** Moves a request's `status`/`statusText` only while `holds` says it is still as the caller saw it. */
const claim = async (
	id: unknown,
	holds: (row: any) => boolean,
	data: Record<string, any>
) => {
	const key = idOf(id);
	if (!key) return null;
	const set = writeColumns(data, WRITES);
	return inUnit(async tx => {
		await tx.$queryRaw`SELECT id FROM become_agents WHERE id = ${key} FOR UPDATE`;
		const before = await tx.becomeAgent.findUnique({ where: { id: key } });
		if (!before || !holds(before)) return null;
		await tx.becomeAgent.update({ where: { id: key }, data: set });
		return record(before);
	});
};

export const postgresBecomeAgentRepository: BecomeAgentRepository = {
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().becomeAgent.findUnique({ where: { id: key } }))
			: null;
	},
	findPendingFor: async (user, privilege) => {
		const userId = idOf(user);
		return userId && typeof privilege === "string"
			? record(
					await exec().becomeAgent.findFirst({
						where: { userId, status: false, privilege },
						orderBy: { createdAt: "asc" },
					})
				)
			: null;
	},
	findApprovedByBusinessName: async businessName =>
		typeof businessName === "string"
			? record(
					await exec().becomeAgent.findFirst({
						where: { businessName, status: true, statusText: "approved" },
						orderBy: { createdAt: "asc" },
					})
				)
			: null,
	create: async data =>
		record(
			await exec().becomeAgent.create({
				data: { id: newId(), ...writeColumns(data as any, WRITES) } as any,
			})
		),
	listDetailed: async () =>
		(
			await exec().becomeAgent.findMany({
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
				include: detailed,
			})
		).map(shown),
	findDetailed: async id => {
		const key = idOf(id);
		const row = key
			? await exec().becomeAgent.findUnique({
					where: { id: key },
					include: detailed,
				})
			: null;
		return row ? shown(row) : null;
	},
	respond: (id, statusText, reason) =>
		claim(id, row => row.status === false, {
			status: true,
			statusText,
			...(reason === undefined ? {} : { reason }),
		}),
	reopen: async id => {
		const key = idOf(id);
		if (!key) return null;
		return inUnit(async tx => {
			await tx.$queryRaw`SELECT id FROM become_agents WHERE id = ${key} FOR UPDATE`;
			const before = await tx.becomeAgent.findUnique({ where: { id: key } });
			if (!before) return null;
			await tx.becomeAgent.update({
				where: { id: key },
				data: { status: false, statusText: "pending" },
			});
			return record(before);
		});
	},
};

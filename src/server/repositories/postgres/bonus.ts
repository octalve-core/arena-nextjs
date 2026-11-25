import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { personWith, selectPeople, type PersonPath } from "./people";
import { orderBy, pageOf, recordOf, writeColumns } from "./values";
import type { BonusRepository } from "../bonus.repository";

/** What is shown about who gave a bonus and who received it. */
const PEOPLE: PersonPath[] = [
	"firstName",
	"lastName",
	"email",
	"telephone",
	"wallet",
	"avatar",
	"privilege",
	"isAdmin",
];

const record = (row: any) => recordOf(row, { userId: "user" });

const WRITES = {
	money: ["amount"],
	text: ["title", "description", "domain", "channel", "category"],
	json: ["deviceProperties"],
	ids: { user: "userId" },
} as const;

const SORTABLE = {
	createdAt: "createdAt",
	updatedAt: "updatedAt",
	amount: "amount",
	title: "title",
	category: "category",
};

export const postgresBonusRepository: BonusRepository = {
	create: async data => {
		const set = writeColumns(data as any, WRITES);
		const given = (data as any).recipients;
		if (given !== undefined) {
			if (!Array.isArray(given))
				throw new TypeError('"recipients" must be a list');
			set.recipients = given.map((item: unknown) => {
				const id = idOf(item);
				if (!id) throw new TypeError('"recipients" must hold ids');
				return id;
			});
		}
		return record(
			await exec().bonus.create({ data: { id: newId(), ...set } as any })
		);
	},
	pageOfDomain: async (domain, requestQuery) => {
		const where = { domain };
		const [rows, total] = await Promise.all([
			exec().bonus.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: { user: { select: selectPeople(PEOPLE) as any } },
			}),
			exec().bonus.count({ where }),
		]);
		const ids = [...new Set(rows.flatMap(r => r.recipients))];
		const people = ids.length
			? new Map(
					(
						await exec().user.findMany({
							where: { id: { in: ids } },
							select: selectPeople(PEOPLE) as any,
						})
					).map((p: any) => [p.id, personWith(p, PEOPLE)])
				)
			: new Map<string, any>();
		return {
			data: rows.map(row => ({
				...record(row)!,
				user: personWith(row.user, PEOPLE),
				recipients: row.recipients.map(id => people.get(id)).filter(Boolean),
			})),
			total,
		};
	},
};

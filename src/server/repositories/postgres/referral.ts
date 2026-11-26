import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec } from "./exec";
import { personWith, selectPeople, type PersonPath } from "./people";
import { orderBy, pageOf, recordOf } from "./values";
import type { ReferralRepository } from "../referral.repository";

const PEOPLE: PersonPath[] = ["firstName", "lastName", "email", "telephone"];
const record = (row: any) =>
	recordOf(row, { userId: "user", refereeId: "referee" });

const SORTABLE = { createdAt: "createdAt", updatedAt: "updatedAt" };

export const postgresReferralRepository: ReferralRepository = {
	page: async (referee, requestQuery) => {
		const where = referee ? { refereeId: idOf(referee) ?? "" } : {};
		const people = { select: selectPeople(PEOPLE) as any };
		const [rows, total] = await Promise.all([
			exec().referral.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: { user: people, referee: people },
			}),
			exec().referral.count({ where }),
		]);
		return {
			data: rows.map(row => ({
				...record(row)!,
				user: personWith(row.user, PEOPLE),
				referee: personWith(row.referee, PEOPLE),
			})),
			total,
		};
	},
	create: async (user, referee) => {
		const userId = idOf(user);
		const refereeId = idOf(referee);
		if (!userId || !refereeId) throw new TypeError("A referral needs two ids");
		return record(
			await exec().referral.create({
				data: { id: newId(), userId, refereeId },
			})
		);
	},
	findByUser: async userId => {
		const key = idOf(userId);
		return key
			? record(await exec().referral.findUnique({ where: { userId: key } }))
			: null;
	},
};

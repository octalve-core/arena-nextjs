import { Prisma } from "../../lib/prisma";
import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { personWith, selectPeople, type PersonPath } from "./people";
import { orderBy, pageOf, recordOf, writeColumns } from "./values";
import type {
	NotificationReaders,
	NotificationRepository,
} from "../notification.repository";

/**
 * The notification repository on PostgreSQL (ADR 0015, stage 3). The lists of people (who it was sent to, who read it,
 * who it reached, who was notified) are text arrays, so "add me to the readers" is one statement that cannot lose
 * another reader added at the same moment, and a broadcast is one row.
 */

/** What is shown about the people on a notification. */
const PEOPLE: PersonPath[] = [
	"slug",
	"firstName",
	"lastName",
	"email",
	"isEmailVerified",
	"avatar",
	"privilege",
	"isVerified",
];

const RENAMES = { userId: "user", refId: "id" };
const record = (row: any) => recordOf(row, RENAMES);

/** The lists a caller may write: every element must be an id. */
const LISTS = [
	"recipients",
	"isRead",
	"isDeliveredTo",
	"isNotifiedTo",
] as const;

const WRITES = {
	text: ["message", "type", "title", "domain", "channel"],
	plain: ["priority", "fromAdmin"],
	ids: { user: "userId" },
} as const;

const columns = (data: Record<string, any>) => {
	const out = writeColumns(data, WRITES);
	if (data.id !== undefined) {
		if (typeof data.id === "object" && data.id !== null)
			throw new TypeError('"id" must be text');
		out.refId = String(data.id);
	}
	for (const list of LISTS) {
		if (data[list] === undefined) continue;
		if (!Array.isArray(data[list]))
			throw new TypeError(`"${list}" must be a list`);
		out[list] = data[list].map((item: unknown) => {
			const id = idOf(item);
			if (!id) throw new TypeError(`"${list}" must hold ids`);
			return id;
		});
	}
	return out;
};

/** The notification with who sent it and who it went to (a person that no longer exists is left out of the list). */
const withPeople = async (rows: any[]) => {
	const ids = [
		...new Set(
			rows.flatMap(r => [r.userId, ...(r.recipients ?? [])]).filter(Boolean)
		),
	] as string[];
	const people = ids.length
		? new Map(
				(
					await exec().user.findMany({
						where: { id: { in: ids } },
						select: selectPeople(PEOPLE) as Prisma.UserSelect,
					})
				).map(p => [p.id, personWith(p, PEOPLE)])
			)
		: new Map<string, any>();
	return rows.map(row => ({
		...record(row)!,
		user: row.userId ? (people.get(row.userId) ?? null) : null,
		recipients: (row.recipients as string[])
			.map(id => people.get(id))
			.filter(Boolean),
	}));
};

const SORTABLE = {
	createdAt: "createdAt",
	updatedAt: "updatedAt",
	title: "title",
	type: "type",
	priority: "priority",
	domain: "domain",
	channel: "channel",
	fromAdmin: "fromAdmin",
};

const addressed = (userId: unknown): Prisma.NotificationWhereInput => ({
	recipients: { has: idOf(userId) ?? "" },
	type: "notification",
});

const page = async (
	where: Prisma.NotificationWhereInput,
	requestQuery: Record<string, unknown> | undefined
) => {
	const [rows, total] = await Promise.all([
		exec().notification.findMany({
			where,
			orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
			...pageOf(requestQuery),
		}),
		exec().notification.count({ where }),
	]);
	return { data: await withPeople(rows), total };
};

/** The column behind each list, from a fixed list (never from the caller). */
const LIST_COLUMN: Record<NotificationReaders, Prisma.Sql> = {
	isRead: Prisma.sql`is_read`,
	isDeliveredTo: Prisma.sql`is_delivered_to`,
	isNotifiedTo: Prisma.sql`is_notified_to`,
};

export const postgresNotificationRepository: NotificationRepository = {
	create: async data =>
		record(
			await exec().notification.create({
				data: { id: newId(), ...columns(data as any) } as any,
			})
		),
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(await exec().notification.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().notification.findUnique({ where: { id: key } }))
			: null;
	},
	findWithPeople: async id => {
		const key = idOf(id);
		const row = key
			? await exec().notification.findUnique({ where: { id: key } })
			: null;
		return row ? (await withPeople([row]))[0] : null;
	},
	findAddressedTo: async (id, userId) => {
		const key = idOf(id);
		return key
			? record(
					await exec().notification.findFirst({
						where: { id: key, ...addressed(userId) },
					})
				)
			: null;
	},
	findSentOnlyTo: async (id, userId) => {
		const key = idOf(id);
		const who = idOf(userId);
		if (!key || !who) return null;
		return record(
			await exec().notification.findFirst({
				where: { id: key, recipients: { equals: [who] }, type: "notification" },
			})
		);
	},
	allAddressedTo: async userId =>
		(
			await exec().notification.findMany({
				where: addressed(userId),
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
			})
		).map(record),
	pageIncoming: (userId, requestQuery) => page(addressed(userId), requestQuery),
	pageOutgoing: (userId, requestQuery) =>
		page({ type: "notification", userId: idOf(userId) ?? "" }, requestQuery),
	pageForRecipient: (userId, requestQuery) =>
		page(
			{ recipients: { has: idOf(userId) ?? "" }, fromAdmin: true },
			requestQuery
		),
	/** Adds the person to one of the lists, once. One statement: two readers at the same moment are both kept. */
	addReader: async (notification, list, userId) => {
		const key = idOf(notification?._id);
		const who = idOf(userId);
		const column = LIST_COLUMN[list];
		if (!key || !who || !column) return null;
		return inUnit(async tx => {
			await tx.$queryRaw`SELECT id FROM notifications WHERE id = ${key} FOR UPDATE`;
			const before = await tx.notification.findUnique({ where: { id: key } });
			if (!before) return null;
			await tx.$executeRaw(Prisma.sql`
				UPDATE notifications
				SET ${column} = CASE WHEN ${who} = ANY(${column}) THEN ${column} ELSE array_append(${column}, ${who}) END,
				    updated_at = now()
				WHERE id = ${key}`);
			return record(before); // as it was, as `findOneAndUpdate` without `new` answered
		});
	},
	/** Takes the person out of every notification sent to them (and out of its lists). */
	removeFor: async userId => {
		const who = idOf(userId);
		if (!who) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
		const changed = await exec().$executeRaw`
			UPDATE notifications
			SET recipients = array_remove(recipients, ${who}),
			    is_read = array_remove(is_read, ${who}),
			    is_delivered_to = array_remove(is_delivered_to, ${who}),
			    updated_at = now()
			WHERE ${who} = ANY(recipients) AND type = 'notification'`;
		return {
			acknowledged: true,
			matchedCount: changed,
			modifiedCount: changed,
		};
	},
	findInDomain: async (id, domain) => {
		const key = idOf(id);
		return key
			? record(
					await exec().notification.findFirst({ where: { id: key, domain } })
				)
			: null;
	},
};

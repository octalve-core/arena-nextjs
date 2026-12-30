import moment from "moment";
import { Prisma } from "../../lib/prisma";
import { newId } from "../../lib/new-id";
import { serialAfter, type SerialScope } from "../../lib/serial";
import { seesAllRecords } from "../../../shared/roles";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { person, personSelect } from "./people";
import { totalsBy } from "./periods";
import {
	likeText,
	num,
	orderBy,
	pageOf,
	recordOf,
	writeColumns,
} from "./values";
import type {
	ClaimGuard,
	SalesFilter,
	TransactionCriteria,
	TransactionRepository,
} from "../transaction.repository";

/**
 * The transaction repository on PostgreSQL (ADR 0015, stage 3): the same methods and answers as the MongoDB one. The
 * reports are SQL (periods.ts reproduces MongoDB's `$week` and the +01 clock), the claim is a row lock, a search
 * word is plain text, and the agent's profit is left out of a record unless the caller may see it.
 */

/** The agent's profit is theirs alone: a record shown to anyone else does not carry it (`select("-profit")`). */
export const transactionRecord = (row: any, hideProfit = false) => {
	if (row && hideProfit) {
		const { profit: _profit, ...rest } = row;
		return recordOf(rest, { userId: "user" });
	}
	return recordOf(row, { userId: "user" });
};

const WRITES = {
	money: ["amount", "profit", "prevBalance", "balance"],
	plain: [
		"item_id",
		"description",
		"provider",
		"transactionType",
		"type",
		"reference",
		"statusText",
		"status",
		"charged",
		"domain",
		"channel",
		"case",
		"code",
	],
	json: ["deviceProperties", "properties"],
	ids: { user: "userId" },
} as const;
const columns = (data: Record<string, any>) => writeColumns(data, WRITES);

/** A written value for `code` must be a whole number: it is an integer column. */
const checked = (data: Record<string, any>) => {
	const out = columns(data);
	if (out.code !== undefined && !Number.isInteger(Number(out.code)))
		throw new TypeError("A code must be a whole number");
	if (out.code !== undefined) out.code = Number(out.code);
	return out;
};

const SORTABLE = {
	createdAt: "createdAt",
	updatedAt: "updatedAt",
	amount: "amount",
	profit: "profit",
	balance: "balance",
	prevBalance: "prevBalance",
	item_id: "item_id",
	type: "type",
	statusText: "statusText",
	status: "status",
	code: "code",
	reference: "reference",
	provider: "provider",
	transactionType: "transactionType",
};

const contains = (word: unknown) => ({
	contains: likeText(word),
	mode: "insensitive" as const,
});

const networkLike = (word: unknown): Prisma.TransactionWhereInput => ({
	properties: {
		path: ["network"],
		string_contains: likeText(word),
		mode: "insensitive",
	} as any,
});

const whereOf = (c: TransactionCriteria): Prisma.TransactionWhereInput => {
	const and: Prisma.TransactionWhereInput[] = [{ domain: c.domain }];
	if (c.user !== undefined) {
		const id = idOf(c.user);
		and.push({ userId: id ?? "" }); // no such person: no rows
	}
	if (c.typeLike) and.push({ type: contains(c.typeLike) });
	else if (c.type !== undefined) and.push({ type: c.type });
	if (c.delivered) and.push({ status: true });
	if (c.since)
		and.push({
			createdAt: c.before
				? { gte: new Date(c.since), lt: new Date(c.before) }
				: { gte: new Date(c.since) },
		});
	if (c.categoryLike) and.push({ transactionType: contains(c.categoryLike) });
	if (c.networkLike) and.push(networkLike(c.networkLike));
	if (c.delivered || c.code) and.push({ code: c.code || 200 });
	if (c.search)
		and.push({
			OR: [
				{ item_id: contains(c.search) },
				{ description: contains(c.search) },
				{ reference: contains(c.search) },
			],
		});
	return { AND: and };
};

/** The SQL condition for the sales a statistics page adds up (completed live sales, narrowed). */
const salesWhere = (f: SalesFilter): Prisma.Sql => {
	const like = (column: Prisma.Sql, word: string) =>
		Prisma.sql`${column} ILIKE ${`%${likeText(word)}%`}`;
	const parts: Prisma.Sql[] = [
		Prisma.sql`status = true`,
		Prisma.sql`code = 200`,
		Prisma.sql`domain = 'live'`,
	];
	if (f.type) parts.push(Prisma.sql`type = ${f.type}`);
	if (f.typeLike) parts.push(like(Prisma.sql`type`, f.typeLike));
	if (f.categoryLike)
		parts.push(like(Prisma.sql`transaction_type`, f.categoryLike));
	if (f.networkLike)
		parts.push(like(Prisma.sql`properties ->> 'network'`, f.networkLike));
	return Prisma.join(parts, " AND ");
};

/** Does the row, as it stands, still meet the guard of a claim? */
const holds = (row: any, guard: ClaimGuard): boolean =>
	"resCode" in guard
		? row.properties?.resData?.code === guard.resCode
		: "code" in guard
			? row.code === guard.code
			: row.code !== guard.codeIsNot;

export const postgresTransactionRepository: TransactionRepository = {
	create: async data =>
		transactionRecord(
			await exec().transaction.create({
				data: { id: newId(), ...checked(data as any) } as any,
			})
		),
	findById: async id => {
		const key = idOf(id);
		return key
			? transactionRecord(
					await exec().transaction.findUnique({ where: { id: key } })
				)
			: null;
	},
	findByReference: async reference =>
		typeof reference === "string"
			? transactionRecord(
					await exec().transaction.findFirst({
						where: { reference },
						orderBy: { createdAt: "asc" },
					})
				)
			: null,
	findForDisplay: async (id, hideProfit) => {
		const key = idOf(id);
		if (!key) return null;
		const row = await exec().transaction.findUnique({
			where: { id: key },
			include: { user: { select: personSelect() } },
		});
		return row
			? { ...transactionRecord(row, hideProfit)!, user: person(row.user) }
			: null;
	},
	update: async (id, data) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return transactionRecord(
				await exec().transaction.update({
					where: { id: key },
					data: checked(data as any),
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
			return transactionRecord(
				await exec().transaction.delete({ where: { id: key } })
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	totalSuccessfulAmount: async userId => {
		const key = idOf(userId);
		if (!key) return 0;
		const sum = await exec().transaction.aggregate({
			_sum: { amount: true },
			where: { userId: key, status: true },
		});
		return Number(sum._sum.amount ?? 0);
	},
	historyOfUser: async userId => {
		const key = idOf(userId);
		if (!key) return [];
		const rows = await exec().transaction.findMany({
			where: { userId: key },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			include: { user: { select: personSelect({ avatar: true }) } },
		});
		return rows.map(row => ({
			...transactionRecord(row)!,
			user: person(row.user, { avatar: true }),
		}));
	},
	salesSummary: async (user, domain) => {
		const own = idOf(user._id);
		const base = Prisma.sql`domain = ${domain} AND status = true AND code = 200`;
		const ownWhere = own
			? Prisma.sql`${base} AND user_id = ${own}`
			: Prisma.sql`false`;
		const first = user.privilege === "agent" ? base : ownWhere;
		const sinceDay = moment().startOf("day").subtract(1, "hour").toDate();
		const todays = await exec().transaction.count({
			where: {
				domain,
				status: true,
				code: 200,
				createdAt: { gte: sinceDay },
				...(seesAllRecords(user as any) ? {} : { userId: own ?? "" }),
			},
		});
		const [dash1, dash2, dash3, dash4] = await Promise.all([
			totalsBy(exec(), "transactions", first, ["month", "year"]),
			totalsBy(exec(), "transactions", first, ["day", "month", "year"]),
			totalsBy(exec(), "transactions", ownWhere, ["month", "year"]),
			totalsBy(exec(), "transactions", ownWhere, ["day", "month", "year"]),
		]);
		return { dash1, dash2, dash3, dash4, dayCount: todays };
	},
	pageOf: async (criteria, requestQuery, showProfit) => {
		const where = whereOf(criteria);
		const [rows, total] = await Promise.all([
			exec().transaction.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: { user: { select: personSelect() } },
			}),
			exec().transaction.count({ where }),
		]);
		return {
			data: rows.map(row => ({
				...transactionRecord(row, !showProfit)!,
				user: person(row.user),
			})),
			total,
		};
	},
	totalsByType: async criteria =>
		(
			await exec().transaction.groupBy({
				by: ["type"],
				where: whereOf(criteria),
				_count: { _all: true },
				_sum: { amount: true, profit: true },
			})
		)
			.map(row => ({
				type: row.type,
				count: row._count._all,
				amount: num(row._sum.amount),
				profit: num(row._sum.profit),
			}))
			.sort((a, b) => b.amount - a.amount || a.type.localeCompare(b.type)),
	periodTotals: async (filter, field = "amount") => {
		const where = salesWhere(filter);
		const [monthly, daily, weekly] = await Promise.all([
			totalsBy(exec(), "transactions", where, ["month", "year"], field),
			totalsBy(exec(), "transactions", where, ["day", "year"], field),
			totalsBy(exec(), "transactions", where, ["week", "year"], field),
		]);
		return { monthly, daily, weekly };
	},
	findApiTransaction: async id => {
		const key = idOf(id);
		return key
			? transactionRecord(
					await exec().transaction.findFirst({
						where: { id: key, channel: "api" },
					})
				)
			: null;
	},
	nextSerial: async (category, scope?: SerialScope) => {
		const where: Prisma.TransactionWhereInput = {};
		if (scope?.user !== undefined) where.userId = idOf(scope.user) ?? "";
		if (scope?.type !== undefined) where.type = scope.type;
		if (scope?.createdAt?.$gte)
			where.createdAt = { gte: new Date(scope.createdAt.$gte) };
		return serialAfter(
			category,
			(
				await exec().transaction.findMany({ where, select: { item_id: true } })
			).map(r => r.item_id)
		);
	},
	changeIf: async (id, guard, data) => {
		const key = idOf(id);
		if (!key) return null;
		const change = checked(data as any);
		return inUnit(async tx => {
			// The row is locked while the guard is read: a second claimant waits here, then reads the row as the first
			// left it, finds the guard no longer holds, and gets nothing.
			await tx.$queryRaw`SELECT id FROM transactions WHERE id = ${key} FOR UPDATE`;
			const before = await tx.transaction.findUnique({ where: { id: key } });
			if (!before || !holds(before, guard)) return null;
			await tx.transaction.update({ where: { id: key }, data: change });
			return transactionRecord(before);
		});
	},
};

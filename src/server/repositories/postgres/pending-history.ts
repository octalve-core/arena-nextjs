import { Prisma } from "../../lib/prisma";
import { newId } from "../../lib/new-id";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { person, personSelect } from "./people";
import { totalsBy } from "./periods";
import { likeText, orderBy, pageOf, recordOf, writeColumns } from "./values";
import type { PendingHistoryRepository } from "../pending-history.repository";

/**
 * The pending-history repository on PostgreSQL (ADR 0015, stage 3): fundings and transfers that wait for, or record,
 * the agent's decision. Same methods and answers as the MongoDB one. The funding key is a unique column (a second
 * funding for the same provider reference is refused by the database, however many arrive at once); a decision and
 * a settlement are claims on a locked row (only the caller that gets the record back moves the money).
 */

const RENAMES = { userId: "user", walletId: "wallet", wallet2Id: "wallet2" };
const record = (row: any) => recordOf(row, RENAMES);
const historyRecord = (row: any) =>
	recordOf(row, { userId: "user", transactionId: "transaction" });

const WRITES = {
	money: ["amount"],
	plain: [
		"status",
		"statusText",
		"domain",
		"type",
		"provider",
		"action",
		"fundingKey",
	],
	json: ["data", "banks"],
	ids: { user: "userId", wallet: "walletId", wallet2: "wallet2Id" },
} as const;
const columns = (data: Record<string, any>) => writeColumns(data, WRITES);

const DECIDED = ["approved", "declined"];

const SORTABLE = {
	createdAt: "createdAt",
	updatedAt: "updatedAt",
	amount: "amount",
	statusText: "statusText",
	status: "status",
	type: "type",
	provider: "provider",
	action: "action",
	domain: "domain",
};

/** A reference from a provider: only text or a number can be one. An object is not a reference, it is nothing. */
const reference = (value: unknown): string | number | null =>
	typeof value === "string" || typeof value === "number" ? value : null;

const atPath = (
	path: string[],
	value: string | number
): Prisma.PendingHistoryWhereInput => ({
	data: { path, equals: value },
});

/** The people and histories a record refers to, for showing to the agent. */
const detailed = {
	user: { select: personSelect({ avatar: true }) },
	wallet: true,
	wallet2: {
		include: { user: { select: personSelect({ avatar: true }) } },
	},
} satisfies Prisma.PendingHistoryInclude;

const shown = (row: any) => ({
	...record(row)!,
	user: person(row.user, { avatar: true }),
	wallet: row.wallet ? historyRecord(row.wallet) : null,
	wallet2: row.wallet2
		? {
				...historyRecord(row.wallet2)!,
				user: person(row.wallet2.user, { avatar: true }),
			}
		: null,
});

/**
 * Narrows to fundings of the people whose name, e-mail or telephone number contains `search`, or whose amount equals
 * it. A search that matches nobody lists nobody (ISS-0045). The person is matched in the same query (the user table
 * is in this database), not through a list of ids.
 */
const searchWhere = (search: unknown): Prisma.PendingHistoryWhereInput => {
	if (!search) return {};
	const word = {
		contains: likeText(search),
		mode: "insensitive" as const,
	};
	const any: Prisma.PendingHistoryWhereInput[] = [
		{
			user: {
				OR: [
					{ firstName: word },
					{ lastName: word },
					{ email: word },
					{ telephone: word },
				],
			},
		},
	];
	if (!isNaN(search as any))
		any.push({ amount: new Prisma.Decimal(Number(search)) });
	return { OR: any };
};

export const postgresPendingHistoryRepository: PendingHistoryRepository = {
	create: async data =>
		record(
			await exec().pendingHistory.create({
				data: { id: newId(), ...columns(data as any) } as any,
			})
		),
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().pendingHistory.findUnique({ where: { id: key } }))
			: null;
	},
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(await exec().pendingHistory.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	findByNestedReference: async ref => {
		const value = reference(ref);
		return value === null
			? null
			: record(
					await exec().pendingHistory.findFirst({
						where: atPath(["data", "reference"], value),
						orderBy: { createdAt: "asc" },
					})
				);
	},
	findByEitherReference: async ref => {
		const value = reference(ref);
		return value === null
			? null
			: record(
					await exec().pendingHistory.findFirst({
						where: {
							OR: [
								atPath(["reference"], value),
								atPath(["data", "reference"], value),
							],
						},
						orderBy: { createdAt: "asc" },
					})
				);
	},
	findByTransferCode: async code => {
		const value = reference(code);
		return value === null
			? null
			: record(
					await exec().pendingHistory.findFirst({
						where: atPath(["transfer_code"], value),
						orderBy: { createdAt: "asc" },
					})
				);
	},
	findByMonnifyReference: async ref => {
		const value = reference(ref);
		return value === null
			? null
			: record(
					await exec().pendingHistory.findFirst({
						where: atPath(["transactionReference"], value),
						orderBy: { createdAt: "asc" },
					})
				);
	},
	findByFlutterwaveRef: async ref => {
		const value = reference(ref);
		return value === null
			? null
			: record(
					await exec().pendingHistory.findFirst({
						where: atPath(["flw_ref"], value),
						orderBy: { createdAt: "asc" },
					})
				);
	},
	findByFundingKey: async key =>
		typeof key === "string"
			? record(
					await exec().pendingHistory.findUnique({ where: { fundingKey: key } })
				)
			: null,
	update: async (id, data) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().pendingHistory.update({
					where: { id: key },
					data: columns(data as any),
				})
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	updateOpenCardPayment: async (ref, userId, data) => {
		const value = reference(ref);
		const user = idOf(userId);
		if (value === null || !user) return null;
		const change = columns(data as any);
		return inUnit(async tx => {
			const found = await tx.pendingHistory.findFirst({
				where: { ...atPath(["reference"], value), userId: user },
				orderBy: { createdAt: "asc" },
				select: { id: true },
			});
			if (!found) return null;
			await tx.$queryRaw`SELECT id FROM pending_histories WHERE id = ${found.id} FOR UPDATE`;
			return record(
				await tx.pendingHistory.update({
					where: { id: found.id },
					data: change,
				})
			);
		});
	},

	decide: async (id, action) => {
		const key = idOf(id);
		if (!key) return null;
		const change = columns({ action });
		return inUnit(async tx => {
			await tx.$queryRaw`SELECT id FROM pending_histories WHERE id = ${key} FOR UPDATE`;
			const before = await tx.pendingHistory.findUnique({ where: { id: key } });
			if (!before || DECIDED.includes(before.action)) return null;
			await tx.pendingHistory.update({ where: { id: key }, data: change });
			return record(before);
		});
	},
	settleUnlessSuccess: async (id, data) => {
		const key = idOf(id);
		if (!key) return null;
		const change = columns(data as any);
		return inUnit(async tx => {
			await tx.$queryRaw`SELECT id FROM pending_histories WHERE id = ${key} FOR UPDATE`;
			const before = await tx.pendingHistory.findUnique({ where: { id: key } });
			if (!before || /^success$/i.test(before.statusText)) return null;
			await tx.pendingHistory.update({ where: { id: key }, data: change });
			return record(before);
		});
	},
	setAction: async (id, action) =>
		postgresPendingHistoryRepository.update(id, { action }),

	findDetailed: async id => {
		const key = idOf(id);
		if (!key) return null;
		const row = await exec().pendingHistory.findUnique({
			where: { id: key },
			include: detailed,
		});
		return row ? shown(row) : null;
	},

	fundingByProvider: async () => {
		const one = async (provider: string) => {
			const where = Prisma.sql`domain = 'live' AND action = 'approved' AND provider = ${provider}`;
			const [monthly, daily, weekly] = await Promise.all([
				totalsBy(exec(), "pending_histories", where, ["month", "year"]),
				totalsBy(exec(), "pending_histories", where, ["day", "year"]),
				totalsBy(exec(), "pending_histories", where, ["week", "year"]),
			]);
			return { monthly, daily, weekly };
		};
		const [flutterwave, monnify, paystack, budpay, manual] = await Promise.all(
			["flutterwave", "monnify", "paystack", "budpay", "manual"].map(one)
		);
		return { flutterwave, monnify, paystack, budpay, manual };
	},

	pageAwaitingApproval: async (options, requestQuery) => {
		const where: Prisma.PendingHistoryWhereInput = {
			AND: [
				{
					domain: options.domain,
					action: { notIn: ["approved"] },
					type: options.type,
				},
				searchWhere(options.search),
			],
		};
		const [rows, total] = await Promise.all([
			exec().pendingHistory.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: detailed,
			}),
			exec().pendingHistory.count({ where }),
		]);
		return { data: rows.map(shown), total };
	},

	pageOfProviderFundings: async (options, requestQuery) => {
		const where: Prisma.PendingHistoryWhereInput = {
			AND: [
				{
					provider: String(options.provider ?? "").toLowerCase(),
					walletId: { not: null },
				},
				searchWhere(options.search),
			],
		};
		const [rows, total] = await Promise.all([
			exec().pendingHistory.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: {
					user: { select: personSelect({ avatar: true, telephone: false }) },
					wallet: {
						select: {
							id: true,
							type: true,
							balance: true,
							amount: true,
							prevBalance: true,
							item_id: true,
						},
					},
				},
			}),
			exec().pendingHistory.count({ where }),
		]);
		return {
			data: rows.map(row => {
				const { data: _payload, ...fields } = record(row)!.toObject();
				return {
					...fields,
					user: person(row.user, { avatar: true, telephone: false }),
					wallet: row.wallet
						? {
								_id: row.wallet.id,
								type: row.wallet.type,
								balance: Number(row.wallet.balance),
								amount: Number(row.wallet.amount),
								prevBalance: Number(row.wallet.prevBalance),
								item_id: row.wallet.item_id,
							}
						: null,
				};
			}),
			total,
		};
	},
};

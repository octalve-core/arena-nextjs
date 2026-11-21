import { Prisma } from "../../lib/prisma";
import { newId } from "../../lib/new-id";
import { serialAfter, type SerialScope } from "../../lib/serial";
import { idOf } from "../ids";
import { exec } from "./exec";
import { person, personSelect } from "./people";
import { money, orderBy, pageOf, recordOf, likeText } from "./values";
import type { WalletHistoryRepository } from "../wallet-history.repository";

/**
 * The wallet-history repository on PostgreSQL (ADR 0015, stage 3). The same methods and answers as the MongoDB one;
 * a record has the paths it had (`user`, `transaction`), money as numbers, and a populated person only ever has the
 * fields a list shows (people.ts).
 */

const RENAMES = { userId: "user", transactionId: "transaction" };
const record = (row: any) => recordOf(row, RENAMES);

/** The fields a caller may write, and where each lives. Anything else in the object is dropped, as Mongoose did. */
const MONEY = ["prevBalance", "balance", "amount"] as const;
const PLAIN = [
	"type",
	"item_id",
	"transPath",
	"usage",
	"description",
	"title",
	"case",
	"domain",
	"channel",
	"status",
	"statusText",
] as const;
const JSON_FIELDS = ["data", "deviceProperties"] as const;

const json = (value: unknown) =>
	value === null || value === undefined
		? Prisma.DbNull
		: (value as Prisma.InputJsonValue);

/** The columns a write sets, from an object keyed by the old paths. A reference that is no id is refused. */
const columns = (data: Record<string, any>) => {
	const out: Record<string, any> = {};
	for (const key of MONEY)
		if (data[key] !== undefined) out[key] = money(data[key]);
	for (const key of PLAIN) if (data[key] !== undefined) out[key] = data[key];
	for (const key of JSON_FIELDS)
		if (data[key] !== undefined) out[key] = json(data[key]);
	for (const [path, column] of [
		["user", "userId"],
		["transaction", "transactionId"],
	] as const) {
		if (data[path] === undefined || data[path] === null) continue;
		const id = idOf(data[path]);
		if (!id) throw new TypeError(`"${path}" must be an id`);
		out[column] = id;
	}
	return out;
};

/** Puts each entry's `transaction` in: a Transaction, or a BecomeAgent (the path says which), as `refPath` did. */
const withTransactions = async (rows: any[]) => {
	const wanted = (path: string) => [
		...new Set(
			rows
				.filter(r => r.transactionId && r.transPath === path)
				.map(r => r.transactionId)
		),
	];
	const [transactions, requests] = await Promise.all([
		wanted("Transaction").length
			? exec().transaction.findMany({
					where: { id: { in: wanted("Transaction") } },
				})
			: [],
		wanted("BecomeAgent").length
			? exec().becomeAgent.findMany({
					where: { id: { in: wanted("BecomeAgent") } },
				})
			: [],
	]);
	const byId = new Map<string, any>();
	for (const row of transactions)
		byId.set(`Transaction:${row.id}`, recordOf(row, { userId: "user" }));
	for (const row of requests)
		byId.set(`BecomeAgent:${row.id}`, recordOf(row, { userId: "user" }));
	return byId;
};

const scopeWhere = (scope?: SerialScope): Prisma.WalletHistoryWhereInput => {
	const where: Prisma.WalletHistoryWhereInput = {};
	if (scope?.user !== undefined) {
		const id = idOf(scope.user);
		if (!id) return { id: "" }; // names nobody: matches nothing
		where.userId = id;
	}
	if (scope?.title !== undefined) where.title = scope.title;
	if (scope?.type !== undefined) where.type = scope.type;
	if (scope?.createdAt?.$gte)
		where.createdAt = { gte: new Date(scope.createdAt.$gte) };
	return where;
};

const SORTABLE = {
	createdAt: "createdAt",
	updatedAt: "updatedAt",
	amount: "amount",
	balance: "balance",
	prevBalance: "prevBalance",
	item_id: "item_id",
	title: "title",
	type: "type",
	usage: "usage",
	status: "status",
	statusText: "statusText",
};

export const postgresWalletHistoryRepository: WalletHistoryRepository = {
	create: async data =>
		record(
			await exec().walletHistory.create({
				data: { id: newId(), ...columns(data as any) },
			})
		),
	findByIds: async ids => {
		const keys = (Array.isArray(ids) ? ids : [])
			.map(idOf)
			.filter((v): v is string => !!v);
		if (!keys.length) return [];
		return (
			await exec().walletHistory.findMany({ where: { id: { in: keys } } })
		).map(record);
	},
	findReferralPayments: async (user, referee) =>
		(
			await exec().walletHistory.findMany({
				where: {
					title: "referral",
					AND: [
						{ data: { path: ["user"], equals: String(user) } },
						{ data: { path: ["referee"], equals: String(referee) } },
					],
				},
			})
		).map(record),
	findByData: async (key, value) => {
		if (!["string", "number", "boolean"].includes(typeof value)) return null;
		return record(
			await exec().walletHistory.findFirst({
				where: { data: { path: [key], equals: value as any } },
				orderBy: { createdAt: "asc" },
			})
		);
	},
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().walletHistory.findUnique({ where: { id: key } }))
			: null;
	},
	findByFlutterwaveRef: flwRef =>
		postgresWalletHistoryRepository.findByData("flw_ref", flwRef),
	findForTransaction: async transactionId => {
		const key = idOf(transactionId);
		return key
			? record(
					await exec().walletHistory.findFirst({
						where: { transactionId: key },
						orderBy: { createdAt: "asc" },
					})
				)
			: null;
	},
	removeForTransaction: async transactionId => {
		const key = idOf(transactionId);
		if (!key) return null;
		const found = await exec().walletHistory.findFirst({
			where: { transactionId: key },
			orderBy: { createdAt: "asc" },
		});
		return found ? postgresWalletHistoryRepository.remove(found.id) : null;
	},
	update: async (id, data) => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().walletHistory.update({
					where: { id: key },
					data: columns(data as any),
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
			return record(await exec().walletHistory.delete({ where: { id: key } }));
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	topUpsOfUser: async userId => {
		const key = idOf(userId);
		if (!key) return [];
		const rows = await exec().walletHistory.findMany({
			where: { userId: key, title: "wallet" },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			include: { user: { select: personSelect({ avatar: true }) } },
		});
		return rows.map(row => ({
			...record(row)!,
			user: person(row.user, { avatar: true }),
		}));
	},
	totalsOfUser: async (userId, domain) => {
		const key = idOf(userId);
		const sum = async (where: Prisma.WalletHistoryWhereInput) =>
			key
				? Number(
						(
							await exec().walletHistory.aggregate({
								_sum: { amount: true },
								where: { userId: key, domain, ...where },
							})
						)._sum.amount ?? 0
					)
				: 0;
		const [purchase, commission, wallet, bonus] = await Promise.all([
			sum({ type: "debit", title: "wallet", usage: { notIn: ["wallet"] } }),
			sum({ type: "credit", title: "commission" }),
			sum({ type: "credit", title: "wallet" }),
			sum({ type: "credit", title: "bonus" }),
		]);
		return { purchase, commission, wallet, bonus };
	},
	pageOfHistory: async (options, requestQuery) => {
		const where: Prisma.WalletHistoryWhereInput = { domain: options.domain };
		if (options.userId) {
			const id = idOf(options.userId);
			if (!id) return { data: [], total: 0 };
			where.userId = id;
		}
		if (options.title) where.title = options.title;
		const { search } = options;
		if (search) {
			const any: Prisma.WalletHistoryWhereInput[] = [
				{ item_id: { contains: likeText(search), mode: "insensitive" } },
				{ description: { contains: likeText(search), mode: "insensitive" } },
			];
			if (!isNaN(search)) {
				const n = money(search);
				any.push(
					{ prevBalance: n },
					{ balance: n },
					{ usage: String(search) },
					{ amount: n }
				);
			}
			where.OR = any;
		}
		const [rows, total] = await Promise.all([
			exec().walletHistory.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: { user: { select: personSelect() } },
			}),
			exec().walletHistory.count({ where }),
		]);
		const transactions = await withTransactions(rows);
		return {
			data: rows.map(row => ({
				...record(row)!,
				transaction:
					transactions.get(`${row.transPath}:${row.transactionId}`) ?? null,
				user: person(row.user),
			})),
			total,
		};
	},
	pageOfManual: async (domain, requestQuery) => {
		const where: Prisma.WalletHistoryWhereInput = { case: "manual", domain };
		const [rows, total] = await Promise.all([
			exec().walletHistory.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: { user: { select: personSelect({ wallet: true }) } },
			}),
			exec().walletHistory.count({ where }),
		]);
		const transactions = await withTransactions(rows);
		return {
			data: rows.map(row => ({
				...record(row)!,
				transaction:
					transactions.get(`${row.transPath}:${row.transactionId}`) ?? null,
				user: person(row.user, { wallet: true }),
			})),
			total,
		};
	},
	nextSerial: async (category, scope) =>
		serialAfter(
			category,
			(
				await exec().walletHistory.findMany({
					where: scopeWhere(scope),
					select: { item_id: true },
				})
			).map(r => r.item_id)
		),
};

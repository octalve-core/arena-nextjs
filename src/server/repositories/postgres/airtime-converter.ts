import { newId } from "../../lib/new-id";
import { serialAfter } from "../../lib/serial";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { personWith, selectPeople, type PersonPath } from "./people";
import { orderBy, pageOf, plain, recordOf, writeColumns } from "./values";
import type { AirtimeConverterRepository } from "../airtime-converter.repository";

/** What the screens show about the person who asked (never the whole record: ISS-0050). */
const REQUESTER: PersonPath[] = [
	"avatar",
	"lastName",
	"firstName",
	"email",
	"telephone",
];

const record = (row: any) => recordOf(row, { userId: "user" });
const detailed = { user: { select: selectPeople(REQUESTER) as any } };
const shown = (row: any) => ({
	...record(row)!,
	user: personWith(row.user, REQUESTER),
});

const WRITES = {
	money: ["amount", "returnAmount"],
	text: [
		"reference",
		"item_id",
		"network",
		"bank_name",
		"account_number",
		"account_name",
		"statusText",
		"reason",
		"number_sent_to",
		"credit_mode",
		"domain",
		"channel",
	],
	plain: ["status"],
	ids: { user: "userId" },
} as const;

const SORTABLE = {
	createdAt: "createdAt",
	updatedAt: "updatedAt",
	amount: "amount",
	returnAmount: "returnAmount",
	network: "network",
	statusText: "statusText",
	status: "status",
};

const change = async (
	id: unknown,
	data: Record<string, any>,
	guard: (row: any) => boolean,
	after: boolean
) => {
	const key = idOf(id);
	if (!key) return null;
	const set = writeColumns(data, WRITES);
	return inUnit(async tx => {
		await tx.$queryRaw`SELECT id FROM airtime_converters WHERE id = ${key} FOR UPDATE`;
		const before = await tx.airtimeConverter.findUnique({ where: { id: key } });
		if (!before || !guard(before)) return null;
		const row = await tx.airtimeConverter.update({
			where: { id: key },
			data: set,
		});
		return record(after ? row : before);
	});
};

/** Still waiting for the agent. A declined request has `status: false` too, but it is answered (ISS-0030). */
const unanswered = (row: any) =>
	row.status === false && row.statusText !== "declined";

export const postgresAirtimeConverterRepository: AirtimeConverterRepository = {
	findById: async id => {
		const key = idOf(id);
		return key
			? record(await exec().airtimeConverter.findUnique({ where: { id: key } }))
			: null;
	},
	/** A new request, not saved yet: it has its id already, so the caller can remove it if something goes wrong after the save. */
	build: data =>
		plain({
			_id: newId(),
			statusText: "pending",
			status: false,
			reason: "",
			number_sent_to: "",
			credit_mode: "bank",
			domain: "live",
			channel: "auth",
			...(data as any),
		}),
	save: async (doc: any) => {
		const set = writeColumns(doc, WRITES);
		const saved = record(
			await exec().airtimeConverter.create({
				data: { id: String(doc._id), ...set } as any,
			})
		)!;
		Object.assign(doc, saved.toObject());
		return doc;
	},
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		try {
			return record(
				await exec().airtimeConverter.delete({ where: { id: key } })
			);
		} catch (error: any) {
			if (error?.code === "P2025") return null;
			throw error;
		}
	},
	nextSerial: async (category, scope) => {
		const where: any = {};
		if (scope?.user !== undefined) where.userId = idOf(scope.user) ?? "";
		if (scope?.createdAt?.$gte)
			where.createdAt = { gte: new Date(scope.createdAt.$gte) };
		return serialAfter(
			category,
			(
				await exec().airtimeConverter.findMany({
					where,
					select: { item_id: true },
				})
			).map(r => r.item_id)
		);
	},
	pageOf: async (criteria, requestQuery) => {
		const where =
			criteria.user === undefined ? {} : { userId: idOf(criteria.user) ?? "" };
		const [rows, total] = await Promise.all([
			exec().airtimeConverter.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", SORTABLE),
				...pageOf(requestQuery),
				include: detailed,
			}),
			exec().airtimeConverter.count({ where }),
		]);
		return { data: rows.map(shown), total };
	},
	decline: (id, reason) =>
		change(
			id,
			{ status: false, statusText: "declined", reason },
			unanswered,
			true
		),
	findDetailed: async id => {
		const key = idOf(id);
		const row = key
			? await exec().airtimeConverter.findUnique({
					where: { id: key },
					include: detailed,
				})
			: null;
		return row ? shown(row) : null;
	},
	/** Delivered only while unanswered; answers with it as it was, or null when somebody answered it first. */
	complete: id =>
		change(id, { status: true, statusText: "delivered" }, unanswered, false),
	reopen: (id, statusText) =>
		change(id, { status: false, statusText }, () => true, false),
};

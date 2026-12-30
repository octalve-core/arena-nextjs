import { newId } from "../../lib/new-id";
import type { Prisma } from "../../lib/prisma";
import { idOf } from "../ids";
import { exec, inUnit } from "./exec";
import { walletRecord } from "./wallet";
import { likeText, orderBy, pageOf, plain, writeColumns } from "./values";
import type { UserRepository } from "../user.repository";

/**
 * The user repository on PostgreSQL (ADR 0015, stage 3). The same methods and answers as the MongoDB one, for the
 * record that holds the password hash, the one-time codes and the BVN:
 *
 *   - the JSON of a record never has `password`, `token` or `bvn` (ISS-0050), as the model's `toJSON` guaranteed;
 *   - a query that selects fields (`findForSession`, `findProfile`, the lists) fetches only those columns, so a
 *     secret that is not asked for is not even read;
 *   - every lookup by text refuses what is not a non-empty string (ISS-0056): an object finds nobody;
 *   - which methods answer with the record as it WAS and which as it BECAME is kept exactly as MongoDB had it
 *     (`findOneAndUpdate` without `new`), because callers rely on both.
 */

/** The paths a user has, in the order Mongoose listed them, and the column behind the ones that are references. */
const PATHS = [
	"slug",
	"referralCode",
	"firstName",
	"lastName",
	"email",
	"telephone",
	"bvn",
	"password",
	"isEmailVerified",
	"isToReset",
	"lastVisited",
	"token",
	"tokenVersion",
	"avatar",
	"wallet",
	"privilege",
	"staffRole",
	"gender",
	"organisation",
	"isAdmin",
	"isVerified",
	"bio",
	"case",
	"statusText",
	"status",
	"createdAt",
	"updatedAt",
] as const;
type Path = (typeof PATHS)[number];
const COLUMN: Partial<Record<Path, string>> = {
	avatar: "avatarId",
	wallet: "walletId",
	organisation: "organisationId",
};
const SECRETS: Path[] = ["password", "token", "bvn", "tokenVersion"];

/** Which paths a query returns, and whether the wallet is the wallet itself or just its id. */
interface Shape {
	only?: readonly string[];
	omit?: readonly Path[];
	populateWallet?: boolean;
}

const pathsOf = (shape: Shape): Path[] =>
	shape.only
		? PATHS.filter(p => shape.only!.includes(p))
		: PATHS.filter(p => !shape.omit?.includes(p));

/** The columns to fetch for a shape: exactly the paths it returns, never more. */
const selectOf = (shape: Shape) => {
	const select: Record<string, any> = { id: true };
	for (const path of pathsOf(shape)) {
		if (path === "avatar")
			select.avatar = {
				select: { id: true, url: true, type: true, format: true },
			};
		else if (path === "wallet" && shape.populateWallet) select.wallet = true;
		else select[COLUMN[path] ?? path] = true;
	}
	return select as Prisma.UserSelect;
};

/** A row as the code above the repositories saw a user document. */
const userRecord = (row: any, shape: Shape = {}) => {
	if (!row) return null;
	const fields: Record<string, any> = { _id: row.id };
	for (const path of pathsOf(shape)) {
		if (path === "avatar") {
			if (row.avatar)
				fields.avatar = {
					_id: row.avatar.id,
					url: row.avatar.url,
					type: row.avatar.type,
					format: row.avatar.format,
				};
		} else if (path === "wallet" && shape.populateWallet) {
			if (row.wallet) fields.wallet = walletRecord(row.wallet);
		} else {
			const value = row[COLUMN[path] ?? path];
			if (value !== null && value !== undefined) fields[path] = value;
		}
	}
	return plain(fields, json => {
		for (const secret of SECRETS) delete json[secret];
		return json;
	});
};

const WRITES = {
	text: [
		"referralCode",
		"firstName",
		"lastName",
		"email",
		"telephone",
		"bvn",
		"password",
		"token",
		"privilege",
		"staffRole",
		"gender",
		"bio",
		"case",
		"statusText",
	],
	trim: [
		"firstName",
		"lastName",
		"email",
		"telephone",
		"bvn",
		"bio",
		"case",
		"statusText",
	],
	plain: ["isEmailVerified", "isToReset", "isAdmin", "isVerified", "status"],
	dates: ["lastVisited"],
	ids: {
		avatar: "avatarId",
		wallet: "walletId",
		organisation: "organisationId",
	},
} as const;
const columns = (data: Record<string, any>) => writeColumns(data, WRITES);

/** What `updateProfile` may set. */
const PROFILE_FIELDS = ["firstName", "lastName", "bio", "gender"];

/** `Ünal-Smith Émeka` -> `uenal-smith-emeka`: the text of a slug (lower case, letters and digits, single hyphens). */
const slugify = (text: string): string =>
	text
		.replace(/ß/g, "ss")
		.replace(/ä/gi, m => (m === "ä" ? "ae" : "Ae"))
		.replace(/ö/gi, m => (m === "ö" ? "oe" : "Oe"))
		.replace(/ü/gi, m => (m === "ü" ? "ue" : "Ue"))
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "") || "user";

/** `lastname-firstname`, and `-0000001`, `-0000002` ... when another person already has it (a 7-digit counter). */
const slugFor = async (
	lastName: string,
	firstName: string,
	exceptId?: string
): Promise<string> => {
	const base = slugify(`${lastName} ${firstName}`);
	const taken = await exec().user.findMany({
		where: {
			slug: { startsWith: base },
			...(exceptId ? { id: { not: exceptId } } : {}),
		},
		select: { slug: true },
	});
	const used = new Set<number>();
	for (const { slug } of taken) {
		if (slug === base) used.add(0);
		else {
			const m = new RegExp(
				`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{7})$`
			).exec(slug ?? "");
			if (m) used.add(Number(m[1]));
		}
	}
	if (!used.size) return base;
	return `${base}-${String(Math.max(...used) + 1).padStart(7, "0")}`;
};

/** A lookup value that is not a non-empty string is not a lookup (ISS-0056). */
const text = (value: unknown): string | null =>
	typeof value === "string" && value.length > 0 ? value : null;

const LISTED = {
	createdAt: "createdAt",
	updatedAt: "updatedAt",
	firstName: "firstName",
	lastName: "lastName",
	email: "email",
	telephone: "telephone",
	privilege: "privilege",
	status: "status",
	statusText: "statusText",
	isVerified: "isVerified",
	lastVisited: "lastVisited",
};

const SESSION = [
	"slug",
	"firstName",
	"lastName",
	"email",
	"isEmailVerified",
	"avatar",
	"privilege",
	"staffRole",
	"telephone",
	"status",
	"statusText",
];
const PROFILE = [
	"firstName",
	"lastName",
	"email",
	"avatar",
	"slug",
	"telephone",
	"privilege",
	"staffRole",
	"isEmailVerified",
	"lastVisited",
	"gender",
	"bio",
];
const NO_SECRETS: Shape = { omit: SECRETS, populateWallet: true };
const LIST: Shape = { omit: SECRETS };

const customersWhere = (search?: unknown): Prisma.UserWhereInput => {
	const base: Prisma.UserWhereInput = { privilege: { notIn: ["agent"] } };
	if (!search) return base;
	const word = { contains: likeText(search), mode: "insensitive" as const };
	return {
		...base,
		OR: [
			{ firstName: word },
			{ lastName: word },
			{ email: word },
			{ telephone: word },
		],
	};
};

const found = async (where: Prisma.UserWhereInput, shape: Shape = {}) =>
	userRecord(
		await exec().user.findFirst({
			where,
			select: selectOf(shape),
			orderBy: { createdAt: "asc" },
		}),
		shape
	);

const findId = async (id: unknown, shape: Shape = {}) => {
	const key = idOf(id);
	return key
		? userRecord(
				await exec().user.findUnique({
					where: { id: key },
					select: selectOf(shape),
				}),
				shape
			)
		: null;
};

/** A new password ends every sign-in made before it (`UserAuth` refuses the older version number). */
const ENDS_SESSIONS: Prisma.UserUpdateInput = {
	tokenVersion: { increment: 1 },
};

/**
 * Changes a person and answers with the record as it WAS (`after: false`) or as it BECAME (`after: true`), or null when
 * there is no such person. The row is locked while it is read and changed, so the "was" is what the change replaced.
 */
const change = async (
	id: unknown,
	data: Record<string, any>,
	after: boolean,
	also: Prisma.UserUpdateInput = {}
) => {
	const key = idOf(id);
	if (!key) return null;
	const set = columns(data);
	return inUnit(async tx => {
		await tx.$queryRaw`SELECT id FROM users WHERE id = ${key} FOR UPDATE`;
		const before = await tx.user.findUnique({
			where: { id: key },
			select: selectOf({}),
		});
		if (!before) return null;
		// A new name gives a new slug, as the slug plugin did on an update.
		const first = (set.firstName as string | undefined) ?? before.firstName;
		const last = (set.lastName as string | undefined) ?? before.lastName;
		if (first !== before.firstName || last !== before.lastName)
			set.slug = await slugFor(last, first, key);
		const row = await tx.user.update({
			where: { id: key },
			data: { ...set, ...also },
			select: selectOf({}),
		});
		return userRecord(after ? row : before);
	});
};

export const postgresUserRepository: UserRepository = {
	pageOfCustomers: async (search, requestQuery) => {
		const where = customersWhere(search);
		const [rows, total] = await Promise.all([
			exec().user.findMany({
				where,
				orderBy: orderBy(requestQuery, "-createdAt", LISTED),
				...pageOf(requestQuery),
				select: selectOf(NO_SECRETS),
			}),
			exec().user.count({ where }),
		]);
		return { data: rows.map(r => userRecord(r, NO_SECRETS)), total };
	},
	allCustomers: async search =>
		(
			await exec().user.findMany({
				where: customersWhere(search),
				orderBy: [{ createdAt: "desc" }, { id: "desc" }],
				select: selectOf(NO_SECRETS),
			})
		).map(r => userRecord(r, NO_SECRETS)),
	withWallets: async () =>
		(
			await exec().user.findMany({
				where: { privilege: { notIn: ["agent", "superadmin"] } },
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
				select: selectOf(NO_SECRETS),
			})
		).map(r => userRecord(r, NO_SECRETS)),
	idsMatching: async search => {
		if (!search) return [];
		const word = { contains: likeText(search), mode: "insensitive" as const };
		return (
			await exec().user.findMany({
				where: {
					OR: [
						{ firstName: word },
						{ lastName: word },
						{ email: word },
						{ telephone: word },
					],
				},
				select: { id: true },
			})
		).map(r => r.id);
	},
	setContact: (id, patch) =>
		change(id, { telephone: patch.telephone, email: patch.email }, false),
	findForSignIn: async identifier => {
		const id = text(identifier);
		if (!id) return null;
		return found({ OR: [{ telephone: id }, { email: id.toLowerCase() }] });
	},
	touchLastVisited: id => change(id, { lastVisited: Date.now() }, false),
	findProfile: (id, extended = false) =>
		findId(id, {
			only: extended ? [...PROFILE, "referralCode", "isAdmin"] : PROFILE,
		}),
	findById: id => findId(id),
	findForSession: id =>
		findId(id, { only: [...SESSION, "isAdmin", "tokenVersion"] }),
	findForLogin: async email =>
		text(email) ? found({ email: text(email)! }, { only: SESSION }) : null,
	findByEmail: async email =>
		text(email) ? found({ email: text(email)! }) : null,
	findAgent: () => found({ privilege: "agent" }),
	findByTelephone: async telephone =>
		text(telephone) ? found({ telephone: text(telephone)! }) : null,
	findByBvn: async bvn => (text(bvn) ? found({ bvn: text(bvn)! }) : null),
	findByBvnExcept: async (bvn, id) => {
		const key = idOf(id);
		return text(bvn)
			? found({ bvn: text(bvn)!, ...(key ? { id: { not: key } } : {}) })
			: null;
	},
	findByToken: async token =>
		text(token) ? found({ token: text(token)! }) : null,
	findAwaitingActivation: async token =>
		text(token) ? found({ token: text(token)!, isEmailVerified: false }) : null,
	findAwaitingReset: async (email, token, issuedSince) =>
		text(email) && text(token)
			? found({
					email: text(email)!,
					token: text(token)!,
					isToReset: true,
					resetCodeIssuedAt: { gte: issuedSince },
				})
			: null,
	findByReferralCode: async code =>
		text(code) ? found({ referralCode: text(code)! }) : null,
	findAdminsExcept: async excluded =>
		(
			await exec().user.findMany({
				where: {
					isAdmin: true,
					email: { notIn: (excluded ?? []).filter(e => typeof e === "string") },
				},
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
				select: selectOf(LIST),
			})
		).map(r => userRecord(r, LIST)),
	create: async data => {
		const set = columns(data as any);
		const slug = await slugFor(
			String(set.lastName ?? ""),
			String(set.firstName ?? "")
		);
		const row = await exec().user.create({
			data: { id: newId(), ...set, slug } as any,
			select: selectOf({}),
		});
		return userRecord(row);
	},
	/** Removes a person and the wallet that belongs to them (a wallet cannot outlive its owner). */
	remove: async id => {
		const key = idOf(id);
		if (!key) return null;
		return inUnit(async tx => {
			const row = await tx.user.findUnique({
				where: { id: key },
				select: selectOf({}),
			});
			if (!row) return null;
			await tx.wallet.deleteMany({ where: { userId: key } });
			await tx.user.delete({ where: { id: key } });
			return userRecord(row);
		});
	},
	setWallet: (id, walletId) => change(id, { wallet: walletId }, true),
	setBvn: (id, bvn) => change(id, { bvn }, false),
	activate: (id, password) =>
		change(
			id,
			{
				isEmailVerified: true,
				token: "",
				status: true,
				statusText: "activated",
				password,
			},
			true
		),
	revertToPending: (id, before) =>
		change(
			id,
			{
				isEmailVerified: false,
				token: before.token,
				password: before.password,
				status: false,
				statusText: "pending",
			},
			true
		),
	// an activation code replaces whatever reset code was there
	setToken: (id, token) =>
		change(id, { token, isToReset: false }, false, { resetCodeIssuedAt: null }),
	setPassword: (id, password) => change(id, { password }, true, ENDS_SESSIONS),
	setAvatar: (id, contentId) => change(id, { avatar: contentId }, false),
	// Only what a person may change about themselves: a patch that names a privilege, a password or a flag is not
	// passed on, whoever built it.
	updateProfile: (id, patch) =>
		change(
			id,
			Object.fromEntries(
				Object.entries(patch as Record<string, unknown>).filter(([key]) =>
					PROFILE_FIELDS.includes(key)
				)
			),
			false
		),
	setStatus: (id, active) =>
		change(
			id,
			{ status: active, statusText: active ? "activated" : "suspended" },
			true
		),
	findForAdmin: id => findId(id, NO_SECRETS),
	startReset: (id, token) =>
		change(id, { token, isToReset: true }, false, {
			resetCodeIssuedAt: new Date(),
		}),
	finishReset: (id, password) =>
		change(id, { password, isToReset: false, token: "" }, true, {
			...ENDS_SESSIONS,
			resetCodeIssuedAt: null,
		}),
	setPrivilege: (id, privilege) => change(id, { privilege }, true),
	setStaffRole: (id, staffRole) => change(id, { staffRole }, true),
	hasAgent: async () =>
		(await exec().user.count({ where: { privilege: "agent" } })) > 0,
	findByPrivilege: async privilege =>
		(
			await exec().user.findMany({
				where: privilege ? { privilege } : {},
				orderBy: [{ createdAt: "asc" }, { id: "asc" }],
				select: selectOf(LIST),
			})
		).map(r => userRecord(r, LIST)),
};

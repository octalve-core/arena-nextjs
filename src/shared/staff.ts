/**
 * The people who run the site, and what each may do (ADR 0017).
 *
 * An account with the privilege `agent` and no staff role is an ADMINISTRATOR: it may do everything. An account with
 * the privilege `agent` and a staff role is an EMPLOYEE: it may do what is listed here for that role and nothing
 * else. This table is the only place that says so. The server refuses every route that is not in it
 * (src/server/middleware/staff-access.ts), and the screens read the same table to leave out what would be refused, so
 * the two cannot disagree. A route added later is closed to employees until somebody lists it here.
 *
 * Routes are written as they are registered: `METHOD /mount/path`. Pages are the names in the page registry, without
 * `agent/`.
 */
export type StaffRole = "support" | "finance" | "marketing";

/** What a role may do beyond calling a route: a route that does two things, one of them not for everybody. */
export type StaffAbility = "notify-everyone";

interface RoleRules {
	label: string;
	/** What the role is for, shown where a role is chosen and on the employee's own dashboard. */
	summary: string;
	routes: readonly string[];
	pages: readonly string[];
	abilities: readonly StaffAbility[];
}

/** An account as the server and the screens hold it. */
export interface StaffLike {
	privilege?: string;
	staffRole?: string | null;
	status?: boolean;
	statusText?: string;
}

/** Every employee's own account: their profile, password and picture, and the notifications sent to them. */
export const EVERY_EMPLOYEE = {
	routes: [
		"GET /user/register",
		"PUT /user/register",
		"PUT /user/update-avatar",
		"PUT /user/update-password",
		"POST /file/",
		"GET /notification/",
		"PUT /notification/",
		"PUT /notification/remove-for-me",
		"PATCH /notification/:id",
		"PUT /notification/:id",
		// which services are switched on: every screen reads it
		"GET /usecase/",
	],
	pages: ["dashboard", "settings", "notifications"],
} as const;

/** Reading about customers and what they have bought. */
const READ_CUSTOMERS = [
	"GET /user/manage-users",
	"GET /user/manage-users/:user",
	"GET /transactions/",
] as const;
const CUSTOMER_PAGES = [
	"users",
	"users/profile/[id]",
	"users/wallet/[id]",
	"users/purchase/[id]",
	"transactions",
] as const;

export const STAFF_ROLES: Record<StaffRole, RoleRules> = {
	support: {
		label: "Customer support",
		summary:
			"Looks up customers and their purchases, answers them, suspends or restores an account, and resets a password, wallet PIN or blocked sign-in. Cannot move money or change contact details.",
		routes: [
			...READ_CUSTOMERS,
			"POST /user/manage-users/:user",
			"PATCH /user/manage-users/:user",
			"POST /notification/",
			"GET /notification/:id",
			"GET /feedback/",
		],
		pages: CUSTOMER_PAGES,
		abilities: [],
	},
	finance: {
		label: "Finance",
		summary:
			"Reads the sales report and the transaction and funding figures, settles pending transactions, and approves or declines wallet funding. Cannot credit, debit or give a bonus to a wallet directly.",
		routes: [
			...READ_CUSTOMERS,
			"PUT /user/manage-users/all-users",
			"PUT /transactions/mark-success",
			"PUT /transactions/mark-fail",
			"PUT /transactions/:id/mark-success",
			"PUT /transactions/:id/mark-fail",
			"GET /transactions/sales-report",
			"GET /transactions/data",
			"PATCH /transactions/data",
			"GET /transactions/manage-transactions",
			"POST /transactions/manage-transactions",
			"GET /wallet/manage-wallet-provider",
			"POST /wallet/manage-wallet-provider",
			"GET /wallet/manage-pending-history",
			"PUT /wallet/manage-pending-history/:id",
		],
		pages: [
			...CUSTOMER_PAGES,
			"reports",
			"wallets",
			"wallets/provider",
			"wallets/manage-transactions",
			"wallets/find-transactions",
			"wallets/bonus-data",
			"wallets/wallet-funding",
			"wallets/wallet-funding/[id]",
			"wallets/approvals",
		],
		abilities: [],
	},
	marketing: {
		label: "Marketing",
		summary:
			"Sends notifications to all customers and keeps the frequently asked questions. Cannot see customers, purchases or money.",
		routes: [
			"POST /notification/",
			"DELETE /notification/:id",
			"POST /faqs/",
			"PUT /faqs/",
			"DELETE /faqs/",
		],
		pages: ["faqs"],
		abilities: ["notify-everyone"],
	},
};

export const STAFF_ROLE_NAMES = Object.keys(STAFF_ROLES) as StaffRole[];

export const isStaffRole = (value: unknown): value is StaffRole =>
	typeof value === "string" && Object.hasOwn(STAFF_ROLES, value);

/** Works for the site, with a role that limits what they may do. */
export const isEmployee = (user?: StaffLike | null): boolean =>
	user?.privilege === "agent" && !!user.staffRole;

/** Runs the site, with no such limit. */
export const isAdministrator = (user?: StaffLike | null): boolean =>
	user?.privilege === "agent" && !user.staffRole;

/** The rules of an employee's role; nothing for a role this version does not know. */
const rulesOf = (user: StaffLike): RoleRules | null =>
	isStaffRole(user.staffRole) ? STAFF_ROLES[user.staffRole] : null;

/**
 * May this person call this route, as far as staff roles go? Only employees are limited here: the other guards
 * decide about everyone else.
 */
export const mayCall = (
	user: StaffLike | null | undefined,
	route: string
): boolean =>
	!isEmployee(user) ||
	(EVERY_EMPLOYEE.routes as readonly string[]).includes(route) ||
	!!rulesOf(user!)?.routes.includes(route);

/** May this person open this page of the agent's screens? */
export const mayOpen = (
	user: StaffLike | null | undefined,
	page: string
): boolean =>
	!isEmployee(user) ||
	(EVERY_EMPLOYEE.pages as readonly string[]).includes(page) ||
	!!rulesOf(user!)?.pages.includes(page);

export const mayDo = (
	user: StaffLike | null | undefined,
	ability: StaffAbility
): boolean =>
	!isEmployee(user) || !!rulesOf(user!)?.abilities.includes(ability);

/**
 * An account that works for the site and has been switched off. (A suspended customer may still sign in and read; a
 * person who has left the company may not do anything.)
 */
export const isDisabledStaff = (user?: StaffLike | null): boolean =>
	user?.privilege === "agent" && user.statusText === "suspended";

/** "Administrator", "Finance", ... */
export const staffRoleLabel = (staffRole?: string | null): string =>
	!staffRole
		? "Administrator"
		: isStaffRole(staffRole)
			? STAFF_ROLES[staffRole].label
			: staffRole;

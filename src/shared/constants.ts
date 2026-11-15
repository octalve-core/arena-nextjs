/**
 * Account privilege levels, as stored on `User.privilege` and checked by both
 * the API (route guards) and the UI (which dashboard/views to show).
 */
export const PRIVILEGES = [
	"user",
	"topuser",
	"reseller",
	"agent",
	"superadmin",
] as const;

export type Privilege = (typeof PRIVILEGES)[number];

export const isPrivilege = (value: unknown): value is Privilege =>
	typeof value === "string" &&
	(PRIVILEGES as readonly string[]).includes(value);

/** Privileges allowed to use the API-key (reseller) integration. */
export const API_PRIVILEGES: readonly Privilege[] = ["reseller", "agent"];

import { randomBytes } from "node:crypto";
import { getUniquePasscode } from "../../lib/api-helpers";
import { logError } from "../../lib/logger";
import { isPrismaError } from "../../lib/prisma-errors";
import { ServiceError } from "../../lib/service-error";
import { userRepository } from "../../repositories/user.repository";
import {
	isDisabledStaff,
	isStaffRole,
	STAFF_ROLE_NAMES,
} from "../../../shared/staff";
import { mailProcessUser } from "../user/user.controller";
import { openWallet } from "../wallet/wallet.service";

// The people who run the site (ADR 0017): administrators and employees. A staff account is always a new account, never
// a customer's one promoted: a customer has a balance, purchases and a referral code, and `findAgent` (whose account
// the site's own money goes to) looks for the oldest account with the privilege `agent`.

/** What an administrator chooses from: an employee's role, or no limit at all. */
export const ADMINISTRATOR = "administrator";
const ROLE_CHOICES = [ADMINISTRATOR, ...STAFF_ROLE_NAMES];

export interface NewStaff {
	firstName: string;
	lastName: string;
	email: string;
	telephone: string;
	role: string;
}

/** What the Administration screens show about a person: nothing about their wallet, code or password. */
const publicView = (person: any, ownerId: string, viewerId: string) => ({
	_id: person._id,
	firstName: person.firstName,
	lastName: person.lastName,
	email: person.email,
	telephone: person.telephone,
	staffRole: person.staffRole ?? null,
	state: isDisabledStaff(person)
		? "disabled"
		: person.isEmailVerified
			? "active"
			: "invited",
	lastVisited: person.isEmailVerified ? person.lastVisited : null,
	createdAt: person.createdAt,
	isOwner: String(person._id) === ownerId,
	isYou: String(person._id) === viewerId,
});

/** The role as it is stored: null for an administrator. */
const storedRole = (role: unknown): string | null => {
	if (role === ADMINISTRATOR) return null;
	if (isStaffRole(role)) return role;
	throw new ServiceError(400, "Choose a role from the list", "role", [
		{
			msg: "Choose a role from the list",
			param: "role",
			suggestions: ROLE_CHOICES,
		},
	]);
};

const ownerId = async () =>
	String((await userRepository.findAgent())?._id ?? "");

export async function listStaff(viewerId: unknown) {
	const [people, owner] = await Promise.all([
		userRepository.findByPrivilege("agent"),
		ownerId(),
	]);
	return people.map(person => publicView(person, owner, String(viewerId)));
}

/**
 * Makes the account and e-mails its five-digit code, as the first agent's account is made: the person enters the code
 * on /activate and is then e-mailed a password. Nobody, the administrator included, ever sees either. When the
 * e-mail cannot be sent there is no account left behind that nobody could activate.
 */
export async function createStaff(input: NewStaff, viewerId: unknown) {
	const staffRole = storedRole(input.role);
	const email = input.email.trim().toLowerCase();
	const telephone = input.telephone.trim();

	const taken: { msg: string; param: string }[] = [];
	if (await userRepository.findByEmail(email))
		taken.push({
			msg: "An account with this email already exists",
			param: "email",
		});
	if (await userRepository.findByTelephone(telephone))
		taken.push({
			msg: "An account with this telephone number already exists",
			param: "telephone",
		});
	if (taken.length)
		throw new ServiceError(400, taken[0].msg, taken[0].param, taken);

	let token: string;
	do token = getUniquePasscode(5);
	while (await userRepository.findByToken(token));

	let person: any;
	try {
		person = await userRepository.create({
			firstName: input.firstName,
			lastName: input.lastName,
			email,
			telephone,
			token,
			// never shown and never usable: activation replaces it
			password: randomBytes(24).toString("base64url"),
			privilege: "agent",
			staffRole,
		});
	} catch (error) {
		// the same address sent twice at the same moment: the database lets one through
		if (isPrismaError(error) && error.code === "P2002")
			throw new ServiceError(
				400,
				"An account with this email or telephone number already exists",
				"email"
			);
		throw error;
	}

	try {
		// every account has a wallet, and activation would otherwise open one with a bank account at the provider
		const wallet = await openWallet(person._id, telephone);
		await userRepository.setWallet(person._id, wallet?._id);
		await mailProcessUser({
			firstName: person.firstName,
			lastName: person.lastName,
			email,
			token,
			privilege: "agent",
			subject: "Activate your staff account",
		});
	} catch (error) {
		await userRepository.remove(person._id);
		logError("staff.create_failed", error);
		throw new ServiceError(
			502,
			"The account was not created, because the activation e-mail could not be sent. Please try again.",
			"email"
		);
	}
	return publicView(
		await userRepository.findForAdmin(person._id),
		await ownerId(),
		String(viewerId)
	);
}

/** The staff account to change, if it may be changed: never the owner's, and never one's own. */
const changeable = async (id: unknown, viewerId: unknown) => {
	const person = await userRepository.findById(id);
	// a customer is answered like nobody: this is not the way to change one
	if (person?.privilege !== "agent")
		throw new ServiceError(404, "Staff account not found", "id");
	if (String(person._id) === String(viewerId))
		throw new ServiceError(
			400,
			"You cannot change your own account here",
			"id"
		);
	if (String(person._id) === (await ownerId()))
		throw new ServiceError(
			400,
			"The owner's account cannot be changed or disabled",
			"id"
		);
	return person;
};

export async function changeRole(
	id: unknown,
	role: unknown,
	viewerId: unknown
) {
	const staffRole = storedRole(role);
	const person = await changeable(id, viewerId);
	const after = await userRepository.setStaffRole(person._id, staffRole);
	return publicView(after, await ownerId(), String(viewerId));
}

/** Switches an account off or back on. Off is at once: the next request of a signed-in person is refused. */
export async function setStaffActive(
	id: unknown,
	active: boolean,
	viewerId: unknown
) {
	const person = await changeable(id, viewerId);
	const after = await userRepository.setStatus(person._id, active);
	return publicView(after, await ownerId(), String(viewerId));
}

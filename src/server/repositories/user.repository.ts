import { postgresUserRepository } from "./postgres/user";

/** What the user repository does, whichever database answers (tests/contracts/user-repository.contract.ts). */
export interface UserRepository {
	pageOfCustomers(
		search: unknown,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	allCustomers(search: unknown): PromiseLike<any[]>;
	withWallets(): PromiseLike<any[]>;
	idsMatching(search: unknown): PromiseLike<any[]>;
	setContact(
		id: unknown,
		patch: { telephone?: string; email?: string }
	): PromiseLike<any>;
	findForSignIn(identifier: string): PromiseLike<any>;
	touchLastVisited(id: unknown): PromiseLike<any>;
	findProfile(id: unknown, extended?: boolean): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	findForSession(id: unknown): PromiseLike<any>;
	findForLogin(email: string): PromiseLike<any>;
	findByEmail(email: string): PromiseLike<any>;
	findAgent(): PromiseLike<any>;
	findByTelephone(telephone: string): PromiseLike<any>;
	findByBvn(bvn: string): PromiseLike<any>;
	findByBvnExcept(bvn: string, id: unknown): PromiseLike<any>;
	findByToken(token: string): PromiseLike<any>;
	findAwaitingActivation(token: string): PromiseLike<any>;
	/** the person at that address, if that is their reset code and it was sent at `issuedSince` or later */
	findAwaitingReset(
		email: string,
		token: string,
		issuedSince: Date
	): PromiseLike<any>;
	findByReferralCode(referralCode: string): PromiseLike<any>;
	findAdminsExcept(excludedEmails: string[]): PromiseLike<any[]>;
	create(data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	setWallet(id: unknown, walletId: unknown): PromiseLike<any>;
	setBvn(id: unknown, bvn: string): PromiseLike<any>;
	activate(id: unknown, password: string): PromiseLike<any>;
	revertToPending(
		id: unknown,
		before: { token?: string; password?: string }
	): PromiseLike<any>;
	setToken(id: unknown, token: string): PromiseLike<any>;
	setPassword(id: unknown, password: string): PromiseLike<any>;
	setAvatar(id: unknown, contentId: unknown): PromiseLike<any>;
	updateProfile(id: unknown, patch: object): PromiseLike<any>;
	setStatus(id: unknown, active: boolean): PromiseLike<any>;
	findForAdmin(id: unknown): PromiseLike<any>;
	startReset(id: unknown, token: string): PromiseLike<any>;
	finishReset(id: unknown, password: string): PromiseLike<any>;
	setPrivilege(id: unknown, privilege: string): PromiseLike<any>;
	/** what an employee may do; null makes them an administrator (src/shared/staff.ts) */
	setStaffRole(id: unknown, staffRole: string | null): PromiseLike<any>;
	hasAgent(): PromiseLike<boolean>;
	findByPrivilege(privilege?: string): PromiseLike<any[]>;
}

export const userRepository: UserRepository = postgresUserRepository;

import { postgresWalletRepository } from "./postgres/wallet";

export type Domain = "live" | "test";
/** The four balances a wallet holds (each has a `test_` twin for the test domain). */
export type Pocket = "available" | "commission" | "bonus" | "referral";

/** The stored field for a pocket in a domain: `available` or `test_available`, and so on. */
export const fieldFor = (domain: Domain, pocket: Pocket) =>
	domain === "test" ? `test_${pocket}` : pocket;

/** Reads a pocket's balance from a wallet document as a number (0 when missing). */
export const balanceOf = (wallet: any, domain: Domain, pocket: Pocket) =>
	Number(wallet?.[fieldFor(domain, pocket)] ?? 0);

export const domainOf = (value: unknown): Domain =>
	value === "test" ? "test" : "live";

/**
 * What the wallet repository does, whichever database answers (the MongoDB and the PostgreSQL implementations both
 * have exactly these methods; tests/integration/wallet-repository.test.ts runs the same cases against each).
 */
export interface WalletRepository {
	findByUser(userId: unknown): PromiseLike<any>;
	findByWalletId(walletId: string): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	create(userId: unknown, walletId: string): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	setPin(id: unknown, hashedPin: string): PromiseLike<any>;
	setMonnifyAccount(id: unknown, monnifyAccount: unknown): PromiseLike<any>;
	setCebizWallet(id: unknown, external_cebiz: unknown): PromiseLike<any>;
	setCustomerIdentification(
		id: unknown,
		customeridentification: unknown
	): PromiseLike<any>;
	clearPin(userId: unknown): PromiseLike<any>;
	take(
		userId: unknown,
		domain: Domain,
		pocket: Pocket,
		amount: number
	): PromiseLike<any>;
	add(
		userId: unknown,
		domain: Domain,
		pocket: Pocket,
		amount: number
	): PromiseLike<any>;
	sweepToAvailable(
		userId: unknown,
		domain: Domain,
		pocket: Exclude<Pocket, "available">
	): PromiseLike<{ wallet: any; moved: number }>;
	debit(userId: unknown, domain: Domain, amount: number): PromiseLike<any>;
	credit(userId: unknown, domain: Domain, amount: number): PromiseLike<any>;
	addCommission(
		userId: unknown,
		domain: Domain,
		amount: number
	): PromiseLike<any>;
}

export const walletRepository: WalletRepository = postgresWalletRepository;

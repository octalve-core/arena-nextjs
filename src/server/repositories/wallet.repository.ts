import WalletModel from "../models/wallet.model";
import { byStore } from "../lib/data-store";
import { inSession } from "../lib/transaction";
import { idOf } from "./ids";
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

/**
 * The only code that changes a wallet's balances. Every change is ONE atomic update (`$inc`, with a balance
 * guard for debits), never "read the balance, compute, write it back": two requests at the same moment used to
 * both read the same balance and both write `balance - amount`, spending the money twice (ISS-0025).
 *
 * Every method returns the wallet AFTER the change (or null when a guarded take could not be made), so callers
 * record `balance` from what the database says, not from what they computed.
 */
/** Runs `run` with the id `value` stands for; a value that is no id names nobody, so nothing is found or changed. */
const withId = <T>(value: unknown, run: (id: string) => PromiseLike<T>) => {
	const id = idOf(value);
	return id ? run(id) : Promise.resolve(null);
};

const mongoWalletRepository: WalletRepository = {
	findByUser: (userId: unknown) =>
		withId(userId, user => WalletModel.findOne({ user }, null, inSession())),
	findByWalletId: (walletId: string) =>
		typeof walletId === "string"
			? WalletModel.findOne({ wallet_id: walletId }, null, inSession())
			: Promise.resolve(null),
	findById: (id: unknown) =>
		withId(id, key => WalletModel.findById(key, null, inSession())),

	/** Opens a wallet (every balance zero). Rejects when the person already has one or the ID is taken. */
	create: async (userId: unknown, walletId: string) => {
		const wallet = new WalletModel({ user: userId, wallet_id: walletId });
		await wallet.save(inSession());
		return wallet;
	},
	/** Removes a wallet (undoing an `open` when the rest of a registration failed). */
	remove: (id: unknown) =>
		withId(id, key => WalletModel.findByIdAndDelete(key, inSession())),

	// Things a wallet knows that are not money.
	setPin: (id: unknown, hashedPin: string) =>
		withId(id, key =>
			WalletModel.findByIdAndUpdate(
				key,
				{ wallet_pin: hashedPin },
				inSession({ new: true })
			)
		),
	setMonnifyAccount: (id: unknown, monnifyAccount: unknown) =>
		withId(id, key =>
			WalletModel.findByIdAndUpdate(key, { monnifyAccount }, inSession())
		),
	setCebizWallet: (id: unknown, external_cebiz: unknown) =>
		withId(id, key =>
			WalletModel.findByIdAndUpdate(key, { external_cebiz }, inSession())
		),
	/** The payment provider's identity check on the customer (what it found, or why it failed). */
	setCustomerIdentification: (id: unknown, customeridentification: unknown) =>
		withId(id, key =>
			WalletModel.findByIdAndUpdate(
				key,
				{ customeridentification },
				inSession({ new: true })
			)
		),
	/** Clears the transaction PIN of a person's wallet (the agent's "deactivate wallet PIN"). */
	clearPin: (userId: unknown) =>
		withId(userId, user =>
			WalletModel.findOneAndUpdate({ user }, { wallet_pin: "" }, inSession())
		),

	/** Takes `amount` from a pocket only if it is there. Returns the updated wallet, or null. */
	take: (userId: unknown, domain: Domain, pocket: Pocket, amount: number) => {
		const field = fieldFor(domain, pocket);
		return WalletModel.findOneAndUpdate(
			{ user: userId, [field]: { $gte: amount } },
			{ $inc: { [field]: -amount } },
			inSession({ new: true })
		);
	},

	/** Adds `amount` to a pocket (negative removes, without a guard: for undoing an earlier `add`). */
	add: (userId: unknown, domain: Domain, pocket: Pocket, amount: number) =>
		WalletModel.findOneAndUpdate(
			{ user: userId },
			{ $inc: { [fieldFor(domain, pocket)]: amount } },
			inSession({ new: true })
		),

	/**
	 * Moves everything in a pocket to the spendable balance in one update and returns how much moved (0 when
	 * the pocket was empty). The filter pins the amount that was read, so a concurrent change makes this a
	 * no-op (null) instead of moving a stale amount.
	 */
	sweepToAvailable: async (
		userId: unknown,
		domain: Domain,
		pocket: Exclude<Pocket, "available">
	) => {
		const from = fieldFor(domain, pocket);
		const wallet = await WalletModel.findOne(
			{ user: userId },
			null,
			inSession()
		);
		const amount = Number(wallet?.[from] ?? 0);
		if (!wallet || !(amount > 0)) return { wallet, moved: 0 };
		const after = await WalletModel.findOneAndUpdate(
			{ user: userId, [from]: amount },
			{ $inc: { [from]: -amount, [fieldFor(domain, "available")]: amount } },
			inSession({ new: true })
		);
		return { wallet: after, moved: after ? amount : 0 };
	},

	/** Takes `amount` from the spendable balance only if it is there. Returns the updated wallet, or null. */
	debit: (userId: unknown, domain: Domain, amount: number) =>
		walletRepository.take(userId, domain, "available", amount),

	/** Gives `amount` to the spendable balance (a funding, or a refund). */
	credit: (userId: unknown, domain: Domain, amount: number) =>
		walletRepository.add(userId, domain, "available", amount),

	/** Adds (or, negative, removes) commission earned. */
	addCommission: (userId: unknown, domain: Domain, amount: number) =>
		walletRepository.add(userId, domain, "commission", amount),
};

export const walletRepository: WalletRepository = byStore({
	mongo: mongoWalletRepository,
	postgres: postgresWalletRepository,
});

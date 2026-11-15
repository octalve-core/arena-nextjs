import WalletModel from "../models/wallet.model";

export type Domain = "live" | "test";

const fieldsFor = (domain: Domain) =>
	domain === "test"
		? { available: "test_available", commission: "test_commission" }
		: { available: "available", commission: "commission" };

/**
 * The only code that changes a wallet's balances. Every change is ONE atomic update (`$inc`, with a balance
 * guard for debits), never "read the balance, compute, write it back": two requests at the same moment used to
 * both read the same balance and both write `balance - amount`, spending the money twice.
 */
export const walletRepository = {
	findByUser: (userId: unknown) => WalletModel.findOne({ user: userId }),

	/** Takes `amount` from the spendable balance only if it is there. Returns the updated wallet, or null. */
	debit: (userId: unknown, domain: Domain, amount: number) => {
		const f = fieldsFor(domain);
		return WalletModel.findOneAndUpdate(
			{ user: userId, [f.available]: { $gte: amount } },
			{ $inc: { [f.available]: -amount } },
			{ new: true }
		);
	},

	/** Gives `amount` back to the spendable balance (a refund). */
	credit: (userId: unknown, domain: Domain, amount: number) =>
		WalletModel.findOneAndUpdate(
			{ user: userId },
			{ $inc: { [fieldsFor(domain).available]: amount } },
			{ new: true }
		),

	/** Adds (or, negative, removes) commission earned. */
	addCommission: (userId: unknown, domain: Domain, amount: number) =>
		WalletModel.findOneAndUpdate(
			{ user: userId },
			{ $inc: { [fieldsFor(domain).commission]: amount } },
			{ new: true }
		),
};

import moment from "moment";
import { serialPrefix } from "../../lib/brand";
import { ServiceError } from "../../lib/service-error";
import { inTransaction } from "../../lib/transaction";
import { notificationRepository } from "../../repositories/notification.repository";
import { pendingHistoryRepository } from "../../repositories/pending-history.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
} from "../../repositories/wallet.repository";

// Money coming IN from a payment provider (Paystack, Monnify, Flutterwave, Cebiz): ADR 0014, ISS-0041.
//
// A provider tells us "this person paid" by calling a webhook, and it calls again whenever it is not sure we heard
// (and sometimes twice at the same moment). Crediting must therefore happen ONCE per provider reference, however
// many deliveries arrive, and the credit, its wallet history and the record of the funding must be kept together
// or not at all. The record carries a unique key (`<provider>:<reference>`); of two deliveries at the same moment
// the database lets one record through, and the other's whole unit of work (credit included) is thrown away.

export interface FundingInput {
	provider: "paystack" | "monnify" | "flutterwave" | "cebiz";
	/** the provider's own reference for this payment: what makes a second delivery recognisable */
	reference: string;
	userId: unknown;
	/** what the wallet is credited with (naira) */
	amount: number;
	/** true: the money goes into the wallet now; false: it waits for the agent's approval (nothing moves) */
	credit: boolean;
	/** the wallet-history fields that differ per provider (description, data, status ...) */
	history: Record<string, unknown>;
	/** the funding record's fields that differ per provider (data, statusText, type, action ...) */
	pending: Record<string, unknown>;
	/** the serial number to use instead of a generated one (Monnify keeps the one the client sent) */
	itemId?: (generated: string) => string;
}

/** `duplicate`: this reference was already recorded and nothing changed (no `history`). */
export interface FundingResult {
	duplicate: boolean;
	history?: any;
	pending?: any;
}

const since24h = () => moment(moment().subtract(24, "hours")).toISOString();

/** True when MongoDB refused a record because another one already holds the same funding key. */
const isDuplicateFunding = (error: any) =>
	error?.code === 11000 &&
	(error?.keyPattern?.fundingKey !== undefined ||
		String(error?.message).includes("fundingKey"));

export const fundingKey = (provider: string, reference: string) =>
	`${provider}:${reference}`;

/**
 * Records a funding the provider reported, once. Returns `{ duplicate: true }` (and changes nothing) when this
 * reference was already recorded.
 */
export async function recordFunding(
	input: FundingInput
): Promise<FundingResult> {
	if (!input.reference)
		throw new Error("A funding needs the provider's reference");
	try {
		return await inTransaction(async () => {
			const generated = await walletHistoryRepository.nextSerial(
				serialPrefix("WH|W"),
				{ user: input.userId, title: "wallet", createdAt: { $gte: since24h() } }
			);
			// the balances the history shows are what the database says they became, not what was read earlier
			let before: number;
			let after: number;
			if (input.credit) {
				const wallet = await walletRepository.credit(
					input.userId,
					"live",
					input.amount
				);
				if (!wallet)
					throw new ServiceError(404, "User wallet not found", "user");
				after = balanceOf(wallet, "live", "available");
				before = after - input.amount;
			} else {
				before = balanceOf(
					await walletRepository.findByUser(input.userId),
					"live",
					"available"
				);
				after = before + input.amount;
			}
			const history = await walletHistoryRepository.create({
				user: input.userId,
				prevBalance: before,
				balance: after,
				type: "credit",
				title: "wallet",
				usage: "wallet",
				amount: input.amount,
				item_id: input.itemId ? input.itemId(generated) : generated,
				...input.history,
			});
			const pending = await pendingHistoryRepository.create({
				user: input.userId,
				amount: input.amount,
				...input.pending,
				wallet: history._id,
				fundingKey: fundingKey(input.provider, input.reference),
			});
			return { duplicate: false, history, pending };
		});
	} catch (error) {
		if (isDuplicateFunding(error)) return { duplicate: true };
		throw error;
	}
}

export interface SettleInput {
	pendingId: unknown;
	/** the provider's verdict on a payment we recorded as pending: "success", "failed" ... */
	outcome: string;
	/** what the funding record becomes (status, statusText, data) */
	update: Record<string, unknown>;
	/** on success: the wallet history to write alongside the credit (the rest is filled in) */
	history?: Record<string, unknown>;
	userId: unknown;
	amount: number;
	itemId?: (generated: string) => string;
}

/**
 * A payment we recorded as pending (the customer paid through the app, the provider confirms by webhook) gets its
 * verdict. On success the wallet is credited, once: of two deliveries, only the one that finds the record not yet
 * successful goes on to credit. Returns false when the record had already been settled as a success.
 */
export async function settleFunding(input: SettleInput): Promise<boolean> {
	return inTransaction(async () => {
		const claimed = await pendingHistoryRepository.settleUnlessSuccess(
			input.pendingId,
			input.update
		);
		if (!claimed) return false;
		if (input.outcome !== "success") return true;
		const generated = await walletHistoryRepository.nextSerial(
			serialPrefix("WH|W"),
			{ user: input.userId, title: "wallet", createdAt: { $gte: since24h() } }
		);
		const wallet = await walletRepository.credit(
			input.userId,
			"live",
			input.amount
		);
		if (!wallet) throw new ServiceError(404, "User wallet not found", "user");
		const after = balanceOf(wallet, "live", "available");
		await walletHistoryRepository.create({
			user: input.userId,
			prevBalance: after - input.amount,
			balance: after,
			type: "credit",
			title: "wallet",
			usage: "wallet",
			amount: input.amount,
			item_id: input.itemId ? input.itemId(generated) : generated,
			...input.history,
		});
		return true;
	});
}

/** The funding already recorded for a provider reference, with its wallet history (null when there is none). */
export async function existingFunding(provider: string, reference: string) {
	const pending = await pendingHistoryRepository.findByFundingKey(
		fundingKey(provider, reference)
	);
	if (!pending) return null;
	const history = pending.wallet
		? await walletHistoryRepository.findById(pending.wallet)
		: null;
	return { pending, history };
}

/** Tells the person about their funding. Best effort: a failed notice never undoes or fails the funding. */
export async function notifyFunding(data: {
	user: unknown;
	title: string;
	recipients?: unknown[];
	message: string;
}) {
	try {
		await notificationRepository.create({
			user: data.user,
			title: data.title,
			recipients: data.recipients ?? [data.user],
			message: data.message,
		});
	} catch (error) {
		console.log({ notice: error?.message });
	}
}

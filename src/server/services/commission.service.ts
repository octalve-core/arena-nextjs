import { serialPrefix } from "../lib/brand";
import { since24h } from "../lib/serial";
import { walletHistoryRepository } from "../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
	type Domain,
} from "../repositories/wallet.repository";

/** A commission a purchase earns: worked out when it is bought, paid once the provider is known to have taken it. */
export interface Commission {
	amount: number;
	usage: string;
	description: unknown;
}

/** The purchase a commission belongs to. */
export interface CommissionFor {
	transaction: unknown;
	user: unknown;
	domain: Domain;
	channel?: string;
	deviceProperties?: unknown;
}

/** Adds a commission to the buyer's wallet and records it. Call it inside a unit of work. */
export async function creditCommission(
	commission: Commission,
	purchase: CommissionFor
) {
	const credited = await walletRepository.addCommission(
		purchase.user,
		purchase.domain,
		commission.amount
	);
	const balance = balanceOf(credited, purchase.domain, "commission");
	await walletHistoryRepository.create({
		transaction: purchase.transaction,
		user: purchase.user,
		deviceProperties: purchase.deviceProperties,
		prevBalance: balance - commission.amount,
		balance,
		usage: commission.usage,
		title: "commission",
		type: "credit",
		description: commission.description,
		amount: commission.amount,
		item_id: await walletHistoryRepository.nextSerial(serialPrefix("WH|C"), {
			user: purchase.user,
			title: "commission",
			createdAt: { $gte: since24h() },
		}),
		domain: purchase.domain,
		channel: purchase.channel,
	});
}

/**
 * The commission of a purchase whose outcome was unknown, paid when it is confirmed (ISS-0069). `claimed` is the
 * transaction as it was when the confirmation claimed it, so two confirmations cannot both pay.
 */
export async function payCommissionDue(claimed: any) {
	const due = claimed?.properties?.commissionDue;
	if (!due) return;
	await creditCommission(due, {
		transaction: claimed._id,
		user: claimed.user,
		domain: claimed.domain,
		channel: claimed.channel,
		deviceProperties: claimed.deviceProperties,
	});
}

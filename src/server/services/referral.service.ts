import moment from "moment";
import { referralRepository } from "../repositories/referral.repository";
import { walletHistoryRepository } from "../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
	type Domain,
} from "../repositories/wallet.repository";

export interface ReferralInput {
	/** the person who was referred and has just paid or funded */
	payer: { _id: unknown; firstName?: string; lastName?: string };
	domain: Domain;
	/** the agent's use-case document (the referral switches and limits) */
	usecase: any;
	/** what the bonus is a percentage of */
	amount: number | string;
	/** what triggered it: the transaction type, or the funding provider */
	type?: string;
	/** "transaction" (a purchase) or "wallet" (a funding): the agent chooses which one earns the bonus */
	trigger?: "transaction" | "wallet";
}

/**
 * Pays the person who referred `payer` their bonus, when the agent has switched referral bonuses on for this
 * kind of event and the limit per referred person is not reached. Returns the bonus paid (0 when none).
 *
 * The referrer's balance changes in one atomic update and the history records what the database says the
 * balance became. (The legacy helper read the balance, added in JavaScript and wrote it back, and for the test
 * domain recorded a `balance` that did not include the bonus.)
 */
export async function payReferralBonus(input: ReferralInput): Promise<number> {
	const { payer, domain, usecase, type } = input;
	const trigger = input.trigger ?? "transaction";

	const referral = await referralRepository.findByUser(payer?._id);
	if (!referral) return 0;
	if (
		usecase?.referralBonus !== "enable" ||
		usecase?.referralBonusType !== trigger
	)
		return 0;

	const referrerWallet = await walletRepository.findByUser(referral.referee);
	let bonus = 10;
	if (usecase?.referralBonusFixed === "fixed")
		bonus = Number(usecase?.referralBonusValue);
	if (usecase?.referralBonusFixed === "percentage")
		bonus = (Number(usecase?.referralBonusValue) / 100) * Number(input.amount);

	const paidBefore = await walletHistoryRepository.find({
		"data.user": referral?.user?.toString(),
		"data.referee": referral?.referee?.toString(),
		title: "referral",
	});
	if (!(paidBefore?.length < usecase?.referralBonusLimit)) return 0;
	if (!referrerWallet || !Number.isFinite(bonus)) return 0;

	const after = await walletRepository.add(
		referrerWallet.user,
		domain,
		"referral",
		bonus
	);
	const balance = balanceOf(after, domain, "referral");
	try {
		const since = moment(moment().subtract(24, "hours")).toISOString();
		await walletHistoryRepository.create({
			user: referrerWallet.user,
			prevBalance: balance - bonus,
			balance,
			type: "credit",
			description: `Referral bonus for user ${payer?.lastName} ${payer?.firstName}`,
			item_id: await walletHistoryRepository.nextSerial("WH|R", {
				user: referrerWallet.user,
				title: "referral",
				createdAt: { $gte: since },
			}),
			amount: bonus,
			domain: "live",
			channel: "auth",
			status: true,
			statusText: "funded",
			title: "referral",
			data: {
				user: referral?.user?.toString(),
				referee: referral?.referee?.toString(),
				type,
				case: trigger,
			},
		});
	} catch (error) {
		// no record, no bonus: take it back so the balance and the history agree
		await walletRepository.add(referrerWallet.user, domain, "referral", -bonus);
		throw error;
	}
	return bonus;
}

import { ServiceError } from "../../lib/service-error";
import { inTransaction } from "../../lib/transaction";
import type { ActorContext } from "../../services/context";
import { airtimeConverterRepository } from "../../repositories/airtime-converter.repository";
import { conversionNumberRepository } from "../../repositories/conversion-number.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
} from "../../repositories/wallet.repository";
import { historySerial } from "../wallet/wallet.service";

// The agent marking an airtime-to-cash conversion as paid (ADR 0006). When the customer chose to be paid into the
// wallet that is a credit, so completing is a claim: the conversion is marked delivered first (only while it is
// not completed), the wallet is credited in one atomic update, and all of it is one unit of work (ADR 0014): a
// failure keeps nothing, so the conversion stays open (ISS-0025).

const completed = () =>
	new ServiceError(400, "Conversion already completed", "status");

const declined = () =>
	new ServiceError(400, "Conversion already declined", "status");

/** Which answer got there first, for a request that could not be claimed. */
export const alreadyAnswered = async (id: unknown) =>
	(await airtimeConverterRepository.findById(id))?.statusText === "declined"
		? declined()
		: completed();

export interface CompletedConversion {
	/** what went into the wallet; 0 when the customer is paid by bank transfer */
	credited: number;
	conversion: any;
}

export async function completeConversion(
	ctx: ActorContext,
	id: string
): Promise<CompletedConversion> {
	const conversion = await airtimeConverterRepository.findById(id);
	if (!conversion) throw new ServiceError(404, "Updated data not found", "id");
	if (conversion.status) throw completed();
	// the customer was told no: paying now would contradict that (ISS-0030)
	if (conversion.statusText === "declined") throw declined();

	const intoWallet = conversion.credit_mode === "wallet";
	let amount = 0;
	let item_id = "";
	if (intoWallet) {
		if (!(await walletRepository.findByUser(conversion.user)))
			throw new ServiceError(404, "User wallet not found", "wallet");
		if (conversion.returnAmount)
			amount = Number(Number(conversion.returnAmount).toFixed());
		else {
			const route = await conversionNumberRepository.findByNetwork(
				conversion.network
			);
			amount = (Number(route?.percentage) / 100) * Number(conversion.amount);
		}
		if (!(amount > 0))
			throw new ServiceError(
				400,
				"The amount to credit could not be worked out",
				"amount"
			);
		try {
			item_id = await historySerial(conversion.user, "available");
		} catch (error) {
			throw new ServiceError(400, error.message);
		}
	}

	// One unit of work (ADR 0014): marking it delivered, the credit and the history are kept together or not at
	// all. Of two completions at the same moment only one gets the conversion back from the claim.
	await inTransaction(async () => {
		const claimed = await airtimeConverterRepository.complete(conversion._id);
		if (!claimed) throw await alreadyAnswered(conversion._id);
		if (!intoWallet) return;
		const after = await walletRepository.credit(
			conversion.user,
			"live",
			amount
		);
		if (!after) throw new ServiceError(404, "User wallet not found", "wallet");
		await walletHistoryRepository.create({
			user: conversion.user,
			prevBalance: balanceOf(after, "live", "available") - amount,
			balance: balanceOf(after, "live", "available"),
			type: "credit",
			description: "Airtime to cash wallet funding by the agent",
			amount,
			case: "manual",
			domain: ctx.domain,
			channel: ctx.channel,
			item_id,
			data: conversion,
		});
	});

	return {
		credited: amount,
		conversion: await airtimeConverterRepository.findDetailed(conversion._id),
	};
}

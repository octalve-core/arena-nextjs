import { ServiceError } from "../../lib/service-error";
import { configRepository } from "../../repositories/config.repository";
import {
	chargeAndRecord,
	commissionPercent,
	fetchCatalogue,
	type PurchaseContext,
	type PurchaseResult,
} from "../../services/purchase.service";
import { payReferralBonus } from "../../services/referral.service";

// Electricity-bill business logic (ADR 0006). The money and the records are the shared purchase service's.

export interface ElectricityInput {
	/** PREPAID or POSTPAID */
	type: string;
	disco: string;
	phoneNumber?: string;
	amount: number | string;
	meterNo: string;
	pin?: string;
}

export async function purchaseElectricity(
	ctx: PurchaseContext,
	input: ElectricityInput,
	usecase: any
): Promise<PurchaseResult> {
	const { type, disco, phoneNumber, meterNo } = input;
	const amount = Number(input.amount);
	if (!(amount > 0))
		throw new ServiceError(
			400,
			"Invalid amount, kindly double check",
			"amount"
		);

	const catalogue = await fetchCatalogue(
		"/api/v1/direct/electricity",
		ctx.authorization
	);
	const found = catalogue?.find?.(item => {
		const name = item?.disco ? item?.disco?.toUpperCase() : item?.toUpperCase();
		return name?.includes(disco?.toUpperCase());
	});
	if (!found) throw new ServiceError(400, "Electricity Plan not found");

	const phone = phoneNumber?.split(" ")?.join("");
	const description = `${disco} ${type?.toLowerCase()} electricity purchase of NGN ${input.amount} for ${meterNo}`;
	const record = (resData: unknown) => ({
		transactionType: disco,
		properties: {
			type,
			disco,
			phoneNumber: phone,
			amount: input.amount,
			meterNo,
			resData,
		},
		description,
	});

	return chargeAndRecord({
		ctx,
		pin: input.pin,
		amount,
		type: "electricity",
		serialCode: "TN|E",
		provider: {
			path: "electricity/buy",
			body: { type, disco, phoneNumber: phone, amount: input.amount, meterNo },
		},
		succeeded: resBuy => record(resBuy?.data?.data),
		refused: resErr => record(resErr),
		refusalBody: (resErr, itemId) => ({
			code: resErr?.code ? resErr?.code : 300,
			reference: itemId,
			error: resErr?.error,
		}),
		history: {
			usage: "electricity",
			description: `${disco} electricity purchase`,
		},
		commission: {
			percent: commissionPercent(
				await configRepository.settings(),
				"electricityCommission"
			),
			usage: "electricity",
			description: `${disco} electricity purchase`,
		},
		afterwards: transaction =>
			payReferralBonus({
				payer: ctx.user,
				domain: ctx.domain,
				usecase,
				amount,
				type: transaction?.type,
			}),
	});
}

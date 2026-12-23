import { isWholeCount } from "../../lib/api-helpers";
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

// Education-PIN business logic (ADR 0006). The money and the records are the shared purchase service's.

export interface EducationInput {
	/** WAEC, NECO, JAMB ... */
	type: string;
	numberOfPin: number | string;
	/** JAMB only: "utme" or "de" */
	subType?: string;
	/** JAMB only: the candidate's profile id */
	jambID?: string;
	pin?: string;
}

const JAMB_SUB_TYPES = ["utme", "de"];

/**
 * What a buyer of this privilege pays for one PIN of a plan: their own price when the agent set one, otherwise the
 * plain price. The catalogue shows it and the agent's manual entry charges it (ISS-0029).
 */
export const educationPriceFor = (privilege: string | undefined, plan: any) =>
	(privilege === "reseller" && plan?.resellerPrice) ||
	(privilege === "topuser" && plan?.topuserPrice) ||
	plan?.price;

export async function purchaseEducation(
	ctx: PurchaseContext,
	input: EducationInput,
	usecase: any
): Promise<PurchaseResult & { unitPrice: number }> {
	const { type, numberOfPin, subType, jambID } = input;

	if (type?.toUpperCase() === "JAMB") {
		if (!JAMB_SUB_TYPES.includes(subType?.toLowerCase()))
			throw new ServiceError(400, "", undefined, [
				{
					msg: "Sub type invalid",
					param: "subType",
					suggestions: JAMB_SUB_TYPES,
				},
			]);
		if (!jambID) throw new ServiceError(400, "Jamb ID required", "jambID");
	}
	if (!isWholeCount(numberOfPin))
		throw new ServiceError(
			400,
			"Invalid number of pin(s), kindly double check",
			"numberOfPin"
		);

	const catalogue = await fetchCatalogue(
		"/api/v1/direct/education",
		ctx.authorization
	);
	const product = catalogue?.find?.(item => {
		const name = item?.type || item;
		return name && name?.toUpperCase?.() === type?.toUpperCase();
	});
	if (!product) throw new ServiceError(404, "Invalid type", "type");

	const unitPrice = Number(product?.price);
	const total = unitPrice * Number(numberOfPin);
	const description = `${type} education purchase NGN ${unitPrice} for ${numberOfPin} pin(s)`;

	const result = await chargeAndRecord({
		ctx,
		pin: input.pin,
		amount: total,
		type: "education",
		serialCode: "TN|ED",
		checkProviderBalance: false,
		provider: {
			path: "education/buy",
			body: { type, subType, numberOfPin, jambID },
		},
		succeeded: resBuy => ({
			transactionType: type,
			properties: {
				amount: unitPrice,
				numberOfPin,
				mainAmount: total,
				type,
				subType,
				jambID,
				resData: resBuy?.data?.data,
				data_pin: resBuy?.data?.data?.data_pin,
			},
			description,
		}),
		refused: (resErr, itemId) => ({
			transactionType: type,
			properties: {
				type,
				numberOfPin,
				amount: unitPrice,
				resData: resErr,
				subType,
				jambID,
				mainAmount: total,
			},
			reference: resErr?.reference ? resErr?.reference : itemId,
			description,
		}),
		noAnswerParam: "honourworld",
		history: { usage: "education", description: `${type} education purchase` },
		commission: {
			percent: commissionPercent(
				await configRepository.settings(),
				"educationCommission"
			),
			usage: "education",
			description: "education purchase",
		},
		afterwards: transaction =>
			payReferralBonus({
				payer: ctx.user,
				domain: ctx.domain,
				usecase,
				amount: total,
				type: transaction?.type,
			}),
	});
	return { ...result, unitPrice };
}

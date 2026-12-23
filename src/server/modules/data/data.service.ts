import { ServiceError } from "../../lib/service-error";
import { dataPlanRepository } from "../../repositories/data-plan.repository";
import {
	chargeAndRecord,
	fetchCatalogue,
	type PurchaseContext,
	type PurchaseResult,
} from "../../services/purchase.service";
import { payReferralBonus } from "../../services/referral.service";

// Data-bundle business logic (ADR 0006). The money and the records are the shared purchase service's.

export interface DataInput {
	network: string;
	planId: number | string;
	phone: string;
	pin?: string;
}

/** The agent's on/off switch for each family of plans the provider sells (by the provider's plan name). */
const SWITCH_FOR_PLAN: Record<string, string> = {
	MTN_SME: "mtnSme",
	MTN_SME_2: "mtnSme2",
	MTN_SME2: "mtnSme2",
	MTN_DG: "mtnDg",
	MTN_CG: "mtnCg",
	AIRTEL_DG: "airtelDg",
	AIRTEL_CG: "airtelCg",
	AIRTEL_SME: "airtelSme",
	GLO_CG: "gloCg",
	GLO: "gloNormal",
	GLO_DG: "gloDg",
	GLO_SME: "gloSme",
	"9MOBILE": "mobile9Normal",
	"9MOBILE_CG": "mobile9CG",
	"9MOBILE_DG": "mobile9DG",
	"9MOBILE_SME": "mobile9SME",
};

const off = (param?: string) =>
	new ServiceError(
		400,
		"This service is currently not available, please try again later",
		param
	);

/** What this customer pays for a plan: the agent's price for their privilege; the agent pays the provider's. */
export const priceFor = (
	privilege: string | undefined,
	own: any,
	plan: any
) => {
	let price = own?.price;
	if (privilege === "reseller" && Number(own?.reseller_price) > 0)
		price = Number(own?.reseller_price);
	if (privilege === "topuser" && Number(own?.topuser_price) > 0)
		price = Number(own?.topuser_price);
	if (privilege === "agent") price = Number(plan?.price);
	return price;
};

export async function purchaseData(
	ctx: PurchaseContext,
	input: DataInput,
	usecase: any
): Promise<PurchaseResult & { price: number; plan: any }> {
	const { network, planId } = input;
	const phone = input.phone?.split(" ")?.join("");

	const catalogue = await fetchCatalogue(
		"/api/v1/direct/data",
		ctx.authorization
	);
	const plan = catalogue?.find?.(
		item => item?.network === network && Number(item?.planId) === Number(planId)
	);
	if (!plan) throw new ServiceError(400, "Data Plan not found(1)");

	const planSwitch = SWITCH_FOR_PLAN[plan?.name?.toUpperCase()];
	if (planSwitch && usecase?.[planSwitch] !== "enable") throw off(plan?.name);

	const own = await dataPlanRepository.findByNetworkAndPlan(network, planId);
	if (!own) throw new ServiceError(400, "Data Plan not found(2)");
	if (own?.enabler !== "enable") throw off("data");

	const price = Number(priceFor(ctx.user?.privilege, own, plan));
	const record = (resData: unknown) => ({
		transactionType: plan?.name,
		properties: { phone, network, planId, amount: price, resData },
		description: `${network} Data purchase of NGN ${price} for ${phone} | ${plan?.validity} | ${plan?.allowance}`,
	});

	const result = await chargeAndRecord({
		ctx,
		pin: input.pin,
		amount: price,
		profit: price - Number(plan?.price),
		type: "data",
		serialCode: "TN|D",
		provider: { path: "data/buy", body: { phone, network, planId } },
		succeeded: resBuy => ({
			...record(resBuy?.data?.data),
			profit: price - Number(plan?.price),
		}),
		refused: resErr => record(resErr),
		history: {
			usage: "data",
			description: `${network} ${plan?.allowance} Data purchase`,
		},
		afterwards: transaction =>
			payReferralBonus({
				payer: ctx.user,
				domain: ctx.domain,
				usecase,
				amount: price,
				type: transaction?.type,
			}),
	});
	return { ...result, price, plan };
}

import { isWholeCount, numberWithCommas } from "../../lib/api-helpers";
import { ServiceError } from "../../lib/service-error";
import { configRepository } from "../../repositories/config.repository";
import {
	chargeAndRecord,
	commissionPercent,
	requireService,
	type PurchaseContext,
	type PurchaseResult,
} from "../../services/purchase.service";

// Airtime business logic (ADR 0006): plain inputs, no `req`/`res`, all database access through repositories.
// Refusals are ServiceErrors; the controller turns them into the API's error bodies. The money, the records and
// the rollback are the shared purchase service's; this file says what is particular to airtime.

export const NETWORKS = ["MTN", "AIRTEL", "GLO", "9MOBILE"];

export type { PurchaseContext, PurchaseResult };

export interface AirtimeInput {
	network: string;
	amount: number | string;
	phone: string;
	pin?: string;
	/** "vtu" (default) or "share&sell" */
	type?: string;
}

export interface AirtimePinInput {
	/** the name printed on the cards */
	name?: string;
	network: string;
	/** the value of one card */
	amount: number | string;
	quantity: number | string;
	pin?: string;
}

const invalidNetwork = () =>
	new ServiceError(400, "", undefined, [
		{ msg: "Invalid network type", param: "network", suggesstions: NETWORKS },
	]);

/** The switches and limits for airtime; refuses when the service is off. */
export const loadAirtimeConfig = () => requireService("airtime");

/** The agent's commission for a network, from the given family of settings ("" = airtime, "Card" = PINs). */
const networkCommission = (settings: any, network: string, family = "") => {
	if (!settings) return 1;
	const n = network.toLowerCase();
	const field = n.includes("mtn")
		? `mtn${family}Commission`
		: n.includes("glo")
			? `glo${family}Commission`
			: n.includes("airtel")
				? `airtel${family}Commission`
				: n.includes("9mobile")
					? `mobile9${family}Commission`
					: "";
	return field ? commissionPercent(settings, field) : 1;
};

export async function purchaseAirtime(
	ctx: PurchaseContext,
	input: AirtimeInput,
	usecase: any
): Promise<PurchaseResult> {
	const network = input.network?.toUpperCase();
	const amount = Number(input.amount);
	const phone = input.phone?.split(" ")?.join("");

	if (!NETWORKS.includes(network)) throw invalidNetwork();
	if (amount <= 0)
		throw new ServiceError(
			400,
			"Invalid amount, kindly double check",
			"amount"
		);
	if (usecase?.airtimeMini > amount)
		throw new ServiceError(
			400,
			`Minimum amount that can be initiated is NGN ${numberWithCommas(Number(usecase?.airtimeMini).toFixed(2))}`,
			"airtimeMini"
		);
	if (usecase?.airtimeMax < amount)
		throw new ServiceError(
			400,
			`Maximum amount that can be initiated is NGN ${numberWithCommas(Number(usecase?.airtimeMax).toFixed(2))}`,
			"airtimeMax"
		);

	const type =
		input.type && ["vtu", "share&sell"].includes(input.type.toLowerCase())
			? input.type
			: "vtu";
	const record = (resData: unknown) => ({
		transactionType: `${network}_AIRTIME`,
		properties: {
			network,
			amount: input.amount,
			phone,
			resData,
			type: input.type,
		},
		description: `${network} airtime purchase of NGN ${input.amount} for ${phone}`,
	});

	return chargeAndRecord({
		ctx,
		pin: input.pin,
		amount,
		type: "airtime",
		serialCode: "TN|A",
		provider: {
			path: "airtime/buy",
			body: { phone, network, amount: input.amount, type },
		},
		succeeded: resBuy => record(resBuy?.data?.data),
		refused: resErr => record(resErr),
		history: { usage: "airtime", description: "airtime purchase" },
		commission: {
			percent: networkCommission(await configRepository.settings(), network),
			usage: "airtime",
			description: "airtime purchase",
		},
	});
}

/** Recharge-card PINs: `quantity` cards of `amount` each, charged together. */
export async function purchaseAirtimePin(
	ctx: PurchaseContext,
	input: AirtimePinInput
): Promise<PurchaseResult & { total: number }> {
	const { name, quantity } = input;
	const network = input.network;
	const amount = input.amount;

	if (!NETWORKS.includes(network?.toUpperCase())) throw invalidNetwork();
	if (!(Number(amount) > 0))
		throw new ServiceError(
			400,
			"Invalid amount, kindly double check",
			"amount"
		);
	if (!isWholeCount(quantity))
		throw new ServiceError(
			400,
			"Invalid quantity, kindly double check",
			"quantity"
		);
	const total = Number(amount) * Number(quantity);

	const result = await chargeAndRecord({
		ctx,
		pin: input.pin,
		amount: total,
		type: "airtime_pin",
		serialCode: "TN|AP",
		provider: {
			path: "airtime_pin/buy",
			body: { name, network: network?.toUpperCase(), amount, quantity },
		},
		succeeded: resBuy => ({
			transactionType: `${network}_AIRTIME_PIN`,
			properties: {
				network_amount: amount,
				quantity,
				name_on_card: name,
				network,
				amount: total,
				resData: resBuy?.data?.data,
				data_pin: resBuy?.data?.data?.data_pin,
			},
			description: `${network} Airtime pin purchase of NGN ${numberWithCommas(
				Number(total).toFixed(2)
			)} for quantity: ${quantity}`,
		}),
		refused: resErr => ({
			transactionType: `${network}_AIRTIME_PIN`,
			properties: {
				network,
				amount,
				resData: resErr,
				name_on_card: name,
				quantity,
			},
			description: `${network} airtime pin purchase of NGN ${amount} for quantity ${quantity}`,
		}),
		noAnswerParam: "airtime_pin",
		history: {
			usage: "airtime_pin",
			description: `${network} airtime pin purchase`,
		},
		commission: {
			percent: networkCommission(
				await configRepository.settings(),
				network,
				"Card"
			),
			usage: "airtime_pin",
			description: "airtime pin purchase",
		},
	});
	return { ...result, total };
}

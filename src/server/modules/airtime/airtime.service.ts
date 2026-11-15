import axios from "axios";
import bcrypt from "bcryptjs";
import moment from "moment";
import { getUniquePasscode, numberWithCommas } from "../../lib/api-helpers";
import { serialPrefix } from "../../lib/brand";
import { ServiceError } from "../../lib/service-error";
import { configRepository } from "../../repositories/config.repository";
import { transactionRepository } from "../../repositories/transaction.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import {
	walletRepository,
	type Domain,
} from "../../repositories/wallet.repository";

// Airtime business logic (ADR 0006): plain inputs, no `req`/`res`, all database access through repositories.
// Refusals are ServiceErrors; the controller turns them into the API's error bodies.

export const NETWORKS = ["MTN", "AIRTEL", "GLO", "9MOBILE"];

export interface PurchaseContext {
	user: { _id: unknown; email?: string };
	/** how the caller authenticated: "api" callers (resellers) are exempt from the wallet PIN */
	channel?: string;
	domain: Domain;
	deviceInfo?: unknown;
}

export interface AirtimeInput {
	network: string;
	amount: number | string;
	phone: string;
	pin?: string;
	/** "vtu" (default) or "share&sell" */
	type?: string;
}

export interface PurchaseResult {
	transaction: any;
	/** our serial number for the purchase (what API callers see as the reference) */
	itemId: string;
	/** what the provider answered (the response body), when the domain is live */
	providerData: any;
}

const insufficient = () =>
	new ServiceError(400, "Insuffient wallet fund", "wallet");
const providerUp = () => ({
	baseURL: process.env?.PROVIDER_API_ENDPOINT,
	headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
});
const version = () => process.env.PROVIDER_API_ENDPOINT_VERSION || "v1";

/** The switches and limits for airtime; refuses when the service is off. */
export async function loadAirtimeConfig() {
	const usecase = await configRepository.useCase();
	if (usecase?.airtime !== "enable")
		throw new ServiceError(
			400,
			"This service is currently not available, please try again later",
			"airtime"
		);
	return usecase;
}

/** Maps a provider error's `honourworld` placeholder param to the configured provider's name. */
const namedForProvider = (list: any[] | undefined) =>
	list?.map(item =>
		item?.param?.includes("honourworld")
			? { ...item, param: process.env?.PROVIDER_API_NAME }
			: item
	);

async function checkProviderBalance(amount: number) {
	let res;
	try {
		res = await axios.get(
			`/api/${version()}/wallet/manage-wallet-balance`,
			providerUp()
		);
	} catch (error) {
		console.log({ errorAPI: error.response?.data, message: error?.message });
		const er = error?.response?.data?.message
			? error?.response?.data?.message
			: error?.message;
		throw new ServiceError(
			400,
			er === "Server Error" || er?.includes("getaddrinfo")
				? "Service currently unavailable, try again later"
				: er,
			"provider",
			error?.response?.data?.error
				? namedForProvider(error?.response?.data?.error)
				: undefined
		);
	}
	if (amount > Number(res?.data?.data?.available))
		throw new ServiceError(
			400,
			"Your request could not be processed at this moment, please try again later",
			"provider_balance"
		);
}

export async function purchaseAirtime(
	ctx: PurchaseContext,
	input: AirtimeInput,
	usecase: any
): Promise<PurchaseResult> {
	const { user, domain } = ctx;
	const network = input.network?.toUpperCase();
	const amount = Number(input.amount);
	const phone = input.phone?.split(" ")?.join("");

	if (!NETWORKS.includes(network))
		throw new ServiceError(400, "", undefined, [
			{ msg: "Invalid network type", param: "network", suggesstions: NETWORKS },
		]);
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

	const wallet = await walletRepository.findByUser(user._id);
	if (ctx.channel !== "api" && wallet?.wallet_pin) {
		if (!input.pin)
			throw new ServiceError(
				400,
				"Wallet transaction pin required",
				"wallet_pin"
			);
		if (!(await bcrypt.compare(input.pin, wallet.wallet_pin)))
			throw new ServiceError(400, "Invalid wallet pin", "wallet_pin");
	}

	// An early, readable refusal (and the same error order as before); the debit below is the guard that holds.
	const spendable =
		domain === "test" ? wallet?.test_available : wallet?.available;
	if (amount > Number(spendable)) throw insufficient();
	if (domain === "live") await checkProviderBalance(amount);

	// Take the money atomically; from here on, anything that fails must put it back.
	const debited = await walletRepository.debit(user._id, domain, amount);
	if (!debited) throw insufficient(); // someone else spent it between the check and now
	const balanceAfter = Number(
		domain === "test" ? debited.test_available : debited.available
	);
	const prevBalance = balanceAfter + amount;

	const created = {
		transaction: null as any,
		histories: [] as any[],
	};
	let refunded = false; // the provider-refusal path refunds (and keeps its failed transaction) itself
	const rollBack = async () => {
		for (const h of created.histories)
			await walletHistoryRepository.remove(h._id);
		if (created.transaction)
			await transactionRepository.remove(created.transaction._id);
		await walletRepository.credit(user._id, domain, amount);
	};

	try {
		const date = moment(moment().subtract(24, "hours")).toISOString();
		const itemId = await transactionRepository.nextSerial(
			serialPrefix("TN|A"),
			{
				user: user._id,
				type: "airtime",
				createdAt: { $gte: date },
			}
		);

		let resBuy: any;
		if (domain === "live") {
			const type =
				input.type && ["vtu", "share&sell"].includes(input.type.toLowerCase())
					? input.type
					: "vtu";
			try {
				resBuy = await axios.post(
					`/api/${version()}/airtime/buy`,
					{ phone, network, amount: input.amount, type },
					providerUp()
				);
				console.log({ airtime: resBuy?.data, amount, email: user.email });
			} catch (error) {
				// the provider refused: give the money back, keep a FAILED transaction, and say why
				const resErr = error.response?.data;
				await walletRepository.credit(user._id, domain, amount);
				refunded = true;
				await transactionRepository.create({
					transactionType: `${network}_AIRTIME`,
					provider: process.env.PROVIDER_API_NAME,
					item_id: itemId,
					user: user._id,
					deviceProperties: ctx.deviceInfo,
					type: "airtime",
					properties: {
						network,
						amount: input.amount,
						phone,
						resData: resErr,
						type: input.type,
					},
					status: false,
					code: resErr?.code ? resErr?.code : 300,
					reference: resErr?.reference
						? resErr?.reference
						: getUniquePasscode(10),
					statusText: resErr?.error?.[0]?.msg
						? Array.isArray(resErr?.error?.[0]?.msg)
							? resErr?.error?.[0]?.msg?.[0]
							: resErr?.error?.[0]?.msg?.toString()
						: "failed",
					description: `${network} airtime purchase of NGN ${input.amount} for ${phone}`,
					amount: input.amount,
					domain,
					channel: ctx.channel,
					prevBalance,
					balance: prevBalance,
				});
				console.log(
					{ errorAPI: resErr, message: error?.message, mainErr: resErr?.error },
					"airtime"
				);
				throw new ServiceError(400, "", undefined, undefined, {
					code: resErr?.code,
					reference: itemId,
					error: namedForProvider(resErr?.error),
				});
			}
			if (!resBuy)
				throw new ServiceError(
					400,
					"Transaction could not be completed, please try again later",
					"provider"
				);
		}

		const transaction = await transactionRepository.create({
			item_id: itemId,
			user: user._id,
			type: "airtime",
			properties: {
				network,
				amount: input.amount,
				phone,
				resData: resBuy?.data?.data,
				type: input.type,
			},
			reference: resBuy?.data?.data?.reference
				? resBuy?.data?.data?.reference
				: resBuy?.data?.reference
					? resBuy?.data?.reference
					: getUniquePasscode(10),
			statusText: resBuy?.data?.data?.message
				? resBuy?.data?.data?.message
				: resBuy?.data?.message
					? resBuy?.data?.message
					: "success",
			description: `${network} airtime purchase of NGN ${input.amount} for ${phone}`,
			amount: input.amount,
			domain,
			channel: ctx.channel,
			prevBalance,
			transactionType: `${network}_AIRTIME`,
			provider: process.env.PROVIDER_API_NAME,
			deviceProperties: ctx.deviceInfo,
			balance: balanceAfter,
			code: resBuy?.data?.code ? resBuy?.data?.code : 200,
		});
		created.transaction = transaction;

		const date2 = moment(moment().subtract(24, "hours")).toISOString();
		created.histories.push(
			await walletHistoryRepository.create({
				transaction: transaction._id,
				user: user._id,
				prevBalance,
				balance: balanceAfter,
				usage: "airtime",
				description: "airtime purchase",
				amount: input.amount,
				item_id: await walletHistoryRepository.nextSerial(
					serialPrefix("WH|W"),
					{
						user: user._id,
						title: "wallet",
						createdAt: { $gte: date2 },
					}
				),
				domain,
				deviceProperties: ctx.deviceInfo,
				channel: ctx.channel,
			})
		);

		const settings = await configRepository.settings();
		let commission = 1;
		if (settings) {
			const n = network.toLowerCase();
			if (n.includes("mtn")) commission = settings.mtnCommission;
			if (n.includes("glo")) commission = settings.gloCommission;
			if (n.includes("airtel")) commission = settings.airtelCommission;
			if (n.includes("9mobile")) commission = settings.mobile9Commission;
		}
		const earned = (commission / 100) * amount;
		const commissionBefore = Number(
			domain === "test" ? wallet?.test_commission : wallet?.commission
		);

		created.histories.push(
			await walletHistoryRepository.create({
				transaction: transaction._id,
				user: user._id,
				deviceProperties: ctx.deviceInfo,
				prevBalance: commissionBefore,
				balance: commissionBefore + earned,
				usage: "airtime",
				title: "commission",
				type: "credit",
				description: "airtime purchase",
				amount: earned,
				item_id: await walletHistoryRepository.nextSerial(
					serialPrefix("WH|C"),
					{
						user: user._id,
						title: "commission",
						createdAt: { $gte: date2 },
					}
				),
				domain,
				channel: ctx.channel,
			})
		);
		await walletRepository.addCommission(user._id, domain, earned);

		return { transaction, itemId, providerData: resBuy?.data };
	} catch (error) {
		// Anything that went wrong after the debit puts the money back and removes what was written.
		if (!refunded) await rollBack();
		throw error;
	}
}

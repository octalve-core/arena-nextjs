import axios from "axios";
import bcrypt from "bcryptjs";
import moment from "moment";
import { getUniquePasscode } from "../lib/api-helpers";
import { serialPrefix } from "../lib/brand";
import { selfApiUrl } from "../lib/self-url";
import { ServiceError } from "../lib/service-error";
import { configRepository } from "../repositories/config.repository";
import { transactionRepository } from "../repositories/transaction.repository";
import { walletHistoryRepository } from "../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
	type Domain,
} from "../repositories/wallet.repository";

// What every product purchase has in common (ADR 0006): check the PIN and the money, take the money, ask the
// provider, record the transaction and the wallet history, pay the commission, and put everything back if any of
// it fails. Each product's own service says only what differs (how the price is found, what is sent to the
// provider, what the records say).

export interface PurchaseContext {
	user: {
		_id: unknown;
		email?: string;
		privilege?: string;
		firstName?: string;
		lastName?: string;
	};
	/** how the caller authenticated: "api" callers (resellers) are exempt from the wallet PIN */
	channel?: string;
	domain: Domain;
	deviceInfo?: unknown;
	/** the caller's Authorization header, forwarded when the server reads its own catalogue endpoints */
	authorization?: string;
}

export interface PurchaseResult {
	transaction: any;
	/** our serial number for the purchase (what API callers see as the reference) */
	itemId: string;
	/** what the provider answered (the response body), when the domain is live */
	providerData: any;
}

export const insufficientFunds = () =>
	new ServiceError(400, "Insuffient wallet fund", "wallet");

export const providerRequest = () => ({
	baseURL: process.env?.PROVIDER_API_ENDPOINT,
	headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
});
export const providerPath = (path: string) =>
	`/api/${process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"}/${path}`;

/** Maps a provider error's `honourworld` placeholder param to the configured provider's name. */
export const namedForProvider = (list: any[] | undefined) =>
	list?.map(item =>
		item?.param?.includes("honourworld")
			? { ...item, param: process.env?.PROVIDER_API_NAME }
			: item
	);

/** The agent's switches and limits; refuses when the named service is switched off. */
export async function requireService(name: string) {
	const usecase = await configRepository.useCase();
	if (usecase?.[name] !== "enable")
		throw new ServiceError(
			400,
			"This service is currently not available, please try again later",
			name
		);
	return usecase;
}

const unavailable = (error: any) => {
	const er = error?.response?.data?.message
		? error?.response?.data?.message
		: error?.message;
	return er === "Server Error" || er?.includes("getaddrinfo")
		? "Service currently unavailable, try again later"
		: er;
};

/** The provider's catalogue, read through this server's own `/api/v1/direct/*` endpoint. */
export async function fetchCatalogue(path: string, authorization?: string) {
	let res;
	try {
		res = await axios.get(selfApiUrl(path), {
			headers: { Authorization: authorization, InApp: authorization },
		});
	} catch (error) {
		console.log({ errorAPI: error.response?.data, message: error?.message });
		throw new ServiceError(
			400,
			unavailable(error),
			"honourworld",
			error?.response?.data?.error
		);
	}
	return res?.data?.data?.data || res?.data?.data || res?.data;
}

/** A wallet with a transaction PIN needs it on every purchase made in the app (API callers are exempt). */
export async function requireWalletPin(
	ctx: PurchaseContext,
	wallet: any,
	pin?: string
) {
	if (ctx.channel === "api" || !wallet?.wallet_pin) return;
	if (!pin)
		throw new ServiceError(
			400,
			"Wallet transaction pin required",
			"wallet_pin"
		);
	if (!(await bcrypt.compare(pin, wallet.wallet_pin)))
		throw new ServiceError(400, "Invalid wallet pin", "wallet_pin");
}

/** Refuses when the agent's own balance with the provider cannot cover the purchase. */
export async function checkProviderBalance(amount: number) {
	let res;
	try {
		res = await axios.get(
			providerPath("wallet/manage-wallet-balance"),
			providerRequest()
		);
	} catch (error) {
		console.log({ errorAPI: error.response?.data, message: error?.message });
		throw new ServiceError(
			400,
			unavailable(error),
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

/** A commission percentage from the agent's settings: 1 when there are no settings at all, 0 when unset. */
export const commissionPercent = (settings: any, field: string) => {
	if (!settings) return 1;
	const value = Number(settings[field]);
	return Number.isFinite(value) ? value : 0;
};

export interface ChargeSpec {
	ctx: PurchaseContext;
	pin?: string;
	/** what the wallet is charged */
	amount: number;
	/** the transaction `type` ("data", "cables", ...) and the serial code ("TN|D") */
	type: string;
	serialCode: string;
	/** false for products the legacy flow did not check the provider's balance for */
	checkProviderBalance?: boolean;
	/** the request to the provider; made only on the live domain */
	provider: { path: string; body: Record<string, unknown> };
	/** the transaction fields that differ per product, for a purchase that went through */
	succeeded: (resBuy: any) => Record<string, unknown>;
	/** ... and for one the provider refused (`resErr` is the provider's error body) */
	refused: (resErr: any, itemId: string) => Record<string, unknown>;
	/** the body of the 400 answer when the provider refuses (default: code, reference, mapped errors) */
	refusalBody?: (resErr: any, itemId: string) => Record<string, unknown>;
	/** the `param` of the error when the provider did not answer at all */
	noAnswerParam?: string;
	history: { usage: string; description: unknown };
	commission?: { percent: number; usage: string; description: unknown };
	/** bookkeeping for other people (the referrer's bonus): a failure here never undoes the purchase */
	afterwards?: (transaction: any) => Promise<unknown>;
}

const since24h = () => moment(moment().subtract(24, "hours")).toISOString();

export async function chargeAndRecord(
	spec: ChargeSpec
): Promise<PurchaseResult> {
	const { ctx, amount, type } = spec;
	const { user, domain } = ctx;

	const wallet = await walletRepository.findByUser(user._id);
	await requireWalletPin(ctx, wallet, spec.pin);

	// An early, readable refusal (and the same error order as before); the debit below is the guard that holds.
	if (!(amount <= balanceOf(wallet, domain, "available")))
		throw insufficientFunds();
	if (domain === "live" && spec.checkProviderBalance !== false)
		await checkProviderBalance(amount);

	// Take the money atomically; from here on, anything that fails must put it back.
	const debited = await walletRepository.debit(user._id, domain, amount);
	if (!debited) throw insufficientFunds(); // someone else spent it between the check and now
	const balanceAfter = balanceOf(debited, domain, "available");
	const prevBalance = balanceAfter + amount;

	const created = {
		transaction: null as any,
		histories: [] as any[],
		commission: 0,
	};
	let refunded = false; // the provider-refusal path refunds (and keeps its failed transaction) itself
	const rollBack = async () => {
		for (const h of created.histories)
			await walletHistoryRepository.remove(h._id);
		if (created.transaction)
			await transactionRepository.remove(created.transaction._id);
		if (created.commission)
			await walletRepository.addCommission(
				user._id,
				domain,
				-created.commission
			);
		await walletRepository.credit(user._id, domain, amount);
	};

	const common = {
		user: user._id,
		type,
		provider: process.env.PROVIDER_API_NAME,
		deviceProperties: ctx.deviceInfo,
		domain,
		channel: ctx.channel,
		amount,
		prevBalance,
	};

	try {
		const itemId = await transactionRepository.nextSerial(
			serialPrefix(spec.serialCode),
			{ user: user._id, type, createdAt: { $gte: since24h() } }
		);

		let resBuy: any;
		if (domain === "live") {
			try {
				resBuy = await axios.post(
					providerPath(spec.provider.path),
					spec.provider.body,
					providerRequest()
				);
				console.log({ [type]: resBuy?.data, amount, email: user.email });
			} catch (error) {
				// the provider refused: give the money back, keep a FAILED transaction, and say why
				const resErr = error.response?.data;
				await walletRepository.credit(user._id, domain, amount);
				refunded = true;
				await transactionRepository.create({
					...common,
					item_id: itemId,
					balance: prevBalance,
					status: false,
					charged: false, // refunded just above
					code: resErr?.code ? resErr?.code : 300,
					reference: resErr?.reference
						? resErr?.reference
						: getUniquePasscode(10),
					statusText: resErr?.error?.[0]?.msg
						? Array.isArray(resErr?.error?.[0]?.msg)
							? resErr?.error?.[0]?.msg?.[0]
							: resErr?.error?.[0]?.msg?.toString()
						: "failed",
					...spec.refused(resErr, itemId),
				});
				console.log(
					{ errorAPI: resErr, message: error?.message, mainErr: resErr?.error },
					type
				);
				throw new ServiceError(
					400,
					"",
					undefined,
					undefined,
					spec.refusalBody
						? spec.refusalBody(resErr, itemId)
						: {
								code: resErr?.code,
								reference: itemId,
								error: namedForProvider(resErr?.error),
							}
				);
			}
			if (!resBuy)
				throw new ServiceError(
					400,
					"Transaction could not be completed, please try again later",
					spec.noAnswerParam ?? "provider"
				);
		}

		// The provider took the order but has not finished (its answer code is 400): the person has paid, and it
		// is stored as PENDING (status false) rather than "successful". Confirming it later changes its state only.
		const made = spec.succeeded(resBuy);
		const answerCode = resBuy?.data?.code ? resBuy?.data?.code : 200;
		const pending = [answerCode, (made as any)?.properties?.resData?.code].some(
			c => Number(c) === 400
		);
		const transaction = await transactionRepository.create({
			...common,
			item_id: itemId,
			balance: balanceAfter,
			status: !pending,
			charged: true,
			reference: resBuy?.data?.data?.reference
				? resBuy?.data?.data?.reference
				: resBuy?.data?.reference
					? resBuy?.data?.reference
					: getUniquePasscode(10),
			statusText: resBuy?.data?.data?.message
				? resBuy?.data?.data?.message
				: resBuy?.data?.message
					? resBuy?.data?.message
					: pending
						? "pending"
						: "success",
			code: answerCode,
			...made,
		});
		created.transaction = transaction;

		const since = since24h();
		created.histories.push(
			await walletHistoryRepository.create({
				transaction: transaction._id,
				user: user._id,
				prevBalance,
				balance: balanceAfter,
				usage: spec.history.usage,
				description: spec.history.description,
				amount,
				item_id: await walletHistoryRepository.nextSerial(
					serialPrefix("WH|W"),
					{ user: user._id, title: "wallet", createdAt: { $gte: since } }
				),
				domain,
				deviceProperties: ctx.deviceInfo,
				channel: ctx.channel,
			})
		);

		if (spec.commission) {
			const earned = (spec.commission.percent / 100) * amount;
			const credited = await walletRepository.addCommission(
				user._id,
				domain,
				earned
			);
			created.commission = earned;
			const commissionAfter = balanceOf(credited, domain, "commission");
			created.histories.push(
				await walletHistoryRepository.create({
					transaction: transaction._id,
					user: user._id,
					deviceProperties: ctx.deviceInfo,
					prevBalance: commissionAfter - earned,
					balance: commissionAfter,
					usage: spec.commission.usage,
					title: "commission",
					type: "credit",
					description: spec.commission.description,
					amount: earned,
					item_id: await walletHistoryRepository.nextSerial(
						serialPrefix("WH|C"),
						{ user: user._id, title: "commission", createdAt: { $gte: since } }
					),
					domain,
					channel: ctx.channel,
				})
			);
		}

		if (spec.afterwards)
			try {
				await spec.afterwards(transaction);
			} catch (error) {
				console.log({ afterPurchase: error?.message, type, itemId });
			}

		return { transaction, itemId, providerData: resBuy?.data };
	} catch (error) {
		// Anything that went wrong after the debit puts the money back and removes what was written.
		if (!refunded) await rollBack();
		throw error;
	}
}

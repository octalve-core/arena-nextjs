import axios from "axios";
import { getUniquePasscode } from "../lib/api-helpers";
import { serialPrefix } from "../lib/brand";
import { log, logError } from "../lib/logger";
import { providerRefused } from "../lib/provider-outcome";
import { selfApiUrl } from "../lib/self-url";
import { since24h } from "../lib/serial";
import { ServiceError } from "../lib/service-error";
import { checkWalletPin } from "../lib/wallet-pin";
import { inTransaction } from "../lib/transaction";
import { configRepository } from "../repositories/config.repository";
import { transactionRepository } from "../repositories/transaction.repository";
import { walletHistoryRepository } from "../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
	type Domain,
} from "../repositories/wallet.repository";
import { creditCommission, type Commission } from "./commission.service";

// What every product purchase has in common (ADR 0006): check the PIN and the money, then
//   1. take the money AND record the purchase as pending, as one unit of work (ADR 0014),
//   2. ask the provider,
//   3. record what it said: delivered or still pending (with the commission), or refused (the money goes back).
// A purchase whose outcome nobody knows (no answer, a gateway error, the app stopped) stays pending, for the
// provider or the agent to settle: it is never refunded on a guess, and never without a record (ISS-0069,
// ISS-0070). Each product's own service says only what differs (how the price is found, what is sent to the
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
	/** what the provider answered (the response body), when the domain is live and it did answer */
	providerData: any;
	/** true until the provider is known to have delivered: the person has paid and must not buy it again */
	pending: boolean;
}

/** What a buyer is told about an unconfirmed purchase: the money is taken, so buying again would pay twice. */
export const pendingMessage = (what: string) =>
	`${what} is pending confirmation. Do not buy it again: check your transaction history.`;

export const insufficientFunds = () =>
	new ServiceError(400, "Insuffient wallet fund", "wallet");

/** How long the provider is waited for. After that the purchase stays pending. */
export const PROVIDER_TIMEOUT_MS = 45_000;

export const providerRequest = () => ({
	baseURL: process.env?.PROVIDER_API_ENDPOINT,
	headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
	timeout: PROVIDER_TIMEOUT_MS,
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
	await checkWalletPin(ctx.user._id, wallet.wallet_pin, pin);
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
	/** the agent's margin on it, where the product has one */
	profit?: number;
	/** the transaction `type` ("data", "cables", ...) and the serial code ("TN|D") */
	type: string;
	serialCode: string;
	/** false for products the legacy flow did not check the provider's balance for */
	checkProviderBalance?: boolean;
	/** the request to the provider; made only on the live domain */
	provider: { path: string; body: Record<string, unknown> };
	/** the transaction fields that differ per product, for a purchase that went through */
	succeeded: (resBuy: any) => Record<string, unknown>;
	/** ... and for one that has not gone through: refused (`resErr` is the provider's error body), or unanswered */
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

/** Until the provider's answer is recorded, or this much time has passed, nobody settles the purchase by hand. */
const IN_FLIGHT_MS = PROVIDER_TIMEOUT_MS + 15_000;

/** What a purchase says while nobody knows how it ended: code 400, which is how the provider says "pending". */
const awaiting = (message: string) => ({ code: 400, message });

/** What `open` made and the later steps settle. */
interface Opened {
	transaction: any;
	itemId: string;
	/** the buyer's balance before the purchase */
	prevBalance: number;
	/** the transaction's `properties`, without the in-flight mark */
	properties: Record<string, unknown>;
	commission?: Commission;
}

interface Settled extends PurchaseResult {
	/** the provider answered and the answer is recorded */
	answered: boolean;
}

const logFields = (spec: ChargeSpec, itemId: string) => ({
	userId: String(spec.ctx.user._id),
	type: spec.type,
	itemId,
});

/** Step 1: the money leaves the wallet in the same unit of work that records why. */
function open(spec: ChargeSpec): Promise<Opened> {
	const { ctx, amount, type } = spec;
	const { user, domain } = ctx;

	return inTransaction(async () => {
		const debited = await walletRepository.debit(user._id, domain, amount);
		if (!debited) throw insufficientFunds(); // someone else spent it between the check and now
		const balance = balanceOf(debited, domain, "available");
		const prevBalance = balance + amount;
		const since = since24h();
		const itemId = await transactionRepository.nextSerial(
			serialPrefix(spec.serialCode),
			{ user: user._id, type, createdAt: { $gte: since } }
		);

		const unanswered = awaiting("Waiting for the provider's answer");
		const details: any = spec.refused(unanswered, itemId);
		const commission = spec.commission && {
			amount: (spec.commission.percent / 100) * amount,
			usage: spec.commission.usage,
			description: spec.commission.description,
		};
		const properties = {
			...details.properties,
			resData: unanswered,
			...(commission && { commissionDue: commission }),
		};

		const transaction = await transactionRepository.create({
			user: user._id,
			type,
			provider: process.env.PROVIDER_API_NAME,
			deviceProperties: ctx.deviceInfo,
			domain,
			channel: ctx.channel,
			amount,
			prevBalance,
			balance,
			item_id: itemId,
			status: false,
			charged: true,
			code: 400,
			statusText: "pending",
			reference: getUniquePasscode(10),
			profit: spec.profit ?? 0,
			...details,
			properties:
				domain === "live"
					? { ...properties, inFlightUntil: Date.now() + IN_FLIGHT_MS }
					: properties,
		});
		await walletHistoryRepository.create({
			transaction: transaction._id,
			user: user._id,
			prevBalance,
			balance,
			usage: spec.history.usage,
			description: spec.history.description,
			amount,
			item_id: await walletHistoryRepository.nextSerial(serialPrefix("WH|W"), {
				user: user._id,
				title: "wallet",
				createdAt: { $gte: since },
			}),
			domain,
			deviceProperties: ctx.deviceInfo,
			channel: ctx.channel,
		});
		return {
			transaction,
			itemId,
			prevBalance,
			properties,
			commission,
		};
	});
}

/** Step 3, the provider took the order: delivered, or accepted and still pending. */
function record(
	spec: ChargeSpec,
	opened: Opened,
	answer?: any
): Promise<Settled> {
	const { ctx } = spec;
	const body = answer?.data;
	const made: any = spec.succeeded(answer);
	// The provider took the order but has not finished (its answer code is 400): the person has paid, and it is
	// stored as PENDING (status false) rather than "successful". Confirming it later changes its state only.
	const code = body?.code ? body.code : 200;
	const pending = [code, made?.properties?.resData?.code].some(
		c => Number(c) === 400
	);

	return inTransaction(async () => {
		const claimed = await transactionRepository.changeIf(
			opened.transaction._id,
			{ resCode: 400 },
			{
				status: !pending,
				charged: true,
				reference:
					body?.data?.reference || body?.reference || getUniquePasscode(10),
				statusText:
					body?.data?.message ||
					body?.message ||
					(pending ? "pending" : "success"),
				code,
				...made,
			}
		);
		if (!claimed)
			log("warn", "purchase.already_settled", logFields(spec, opened.itemId));
		else if (opened.commission)
			await creditCommission(opened.commission, {
				transaction: opened.transaction._id,
				user: ctx.user._id,
				domain: ctx.domain,
				channel: ctx.channel,
				deviceProperties: ctx.deviceInfo,
			});
		return {
			transaction: await transactionRepository.findById(opened.transaction._id),
			itemId: opened.itemId,
			providerData: body,
			pending,
			answered: Boolean(claimed),
		};
	});
}

/** Step 3, the provider refused: the money goes back, and the refusal is what the caller is told. */
async function refund(
	spec: ChargeSpec,
	opened: Opened,
	error: any
): Promise<never> {
	const { ctx, amount } = spec;
	const { itemId } = opened;
	const resErr = error?.response?.data;
	const reason = resErr?.error?.[0]?.msg;
	const statusText = reason
		? Array.isArray(reason)
			? reason[0]
			: reason.toString()
		: "failed";

	await inTransaction(async () => {
		const claimed = await transactionRepository.changeIf(
			opened.transaction._id,
			{ resCode: 400 },
			{
				status: false,
				charged: false, // refunded in the same unit of work
				balance: opened.prevBalance,
				profit: 0,
				code: Number(resErr?.code) ? resErr.code : 300,
				reference: resErr?.reference ? resErr.reference : getUniquePasscode(10),
				statusText,
				...spec.refused(resErr, itemId),
			}
		);
		if (!claimed) return;
		await walletRepository.credit(ctx.user._id, ctx.domain, amount);
		await walletHistoryRepository.removeForTransaction(opened.transaction._id);
	});
	log("warn", "purchase.refused", {
		...logFields(spec, itemId),
		status: error?.response?.status,
		code: resErr?.code,
		reason: statusText,
		cause: error?.code,
	});

	const answer: any = spec.refusalBody
		? spec.refusalBody(resErr, itemId)
		: {
				code: resErr?.code,
				reference: itemId,
				error: namedForProvider(resErr?.error),
			};
	throw new ServiceError(400, "", undefined, undefined, {
		...answer,
		// a provider that could not be reached gives no reason of its own
		error: answer.error ?? [
			{
				msg: "Service currently unavailable, try again later",
				param: spec.noAnswerParam ?? "provider",
			},
		],
	});
}

/** Step 3, nobody knows: the purchase stays pending, and its commission waits for a confirmation. */
async function leaveUnconfirmed(
	spec: ChargeSpec,
	opened: Opened,
	error?: any
): Promise<Settled> {
	const { itemId } = opened;
	log("warn", "purchase.unconfirmed", {
		...logFields(spec, itemId),
		status: error?.response?.status,
		cause: error?.code,
	});
	let { transaction } = opened;
	try {
		// the provider is no longer being waited for, so the agent may settle it
		await transactionRepository.changeIf(
			transaction._id,
			{ resCode: 400 },
			{
				properties: {
					...opened.properties,
					resData: awaiting("Waiting for confirmation"),
				},
			}
		);
		transaction =
			(await transactionRepository.findById(transaction._id)) ?? transaction;
	} catch (failure) {
		logError("purchase.not_recorded", failure, logFields(spec, itemId));
	}
	return {
		transaction,
		itemId,
		providerData: undefined,
		pending: true,
		answered: false,
	};
}

async function purchase(spec: ChargeSpec): Promise<Settled> {
	const opened = await open(spec);
	if (spec.ctx.domain !== "live") return record(spec, opened); // calls nobody

	let answer: any;
	try {
		answer = await axios.post(
			providerPath(spec.provider.path),
			spec.provider.body,
			providerRequest()
		);
	} catch (error) {
		if (providerRefused(error)) return refund(spec, opened, error);
		return leaveUnconfirmed(spec, opened, error);
	}
	if (!answer) return leaveUnconfirmed(spec, opened);
	try {
		return await record(spec, opened, answer);
	} catch (error) {
		// The provider has the order: whatever went wrong here, the money is not given back.
		logError("purchase.not_recorded", error, logFields(spec, opened.itemId));
		return leaveUnconfirmed(spec, opened);
	}
}

export async function chargeAndRecord(
	spec: ChargeSpec
): Promise<PurchaseResult> {
	const { ctx, amount, type } = spec;
	const { user, domain } = ctx;

	const wallet = await walletRepository.findByUser(user._id);
	await requireWalletPin(ctx, wallet, spec.pin);

	// An early, readable refusal (and the same error order as before); the debit in `open` is the guard that holds.
	if (!(amount <= balanceOf(wallet, domain, "available")))
		throw insufficientFunds();
	if (domain === "live" && spec.checkProviderBalance !== false)
		await checkProviderBalance(amount);

	// The test domain calls nobody, so all of it can be one unit of work. A live purchase cannot be: the provider
	// is called in the middle, and no database transaction is held open while it answers.
	const { answered, ...result } =
		domain === "live"
			? await purchase(spec)
			: await inTransaction(() => purchase(spec));

	if (answered && spec.afterwards)
		try {
			await spec.afterwards(result.transaction);
		} catch (error) {
			console.log({
				afterPurchase: error?.message,
				type,
				itemId: result.itemId,
			});
		}

	return result;
}

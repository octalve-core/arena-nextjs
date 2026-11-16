import axios from "axios";
import { getUniquePasscode, numberWithCommas } from "../../lib/api-helpers";
import { ServiceError } from "../../lib/service-error";
import { configRepository } from "../../repositories/config.repository";
import { dataPlanRepository } from "../../repositories/data-plan.repository";
import { educationRepository } from "../../repositories/education.repository";
import { transactionRepository } from "../../repositories/transaction.repository";
import { userRepository } from "../../repositories/user.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
} from "../../repositories/wallet.repository";
import { isCharged } from "../../lib/transaction-money";
import type { ActorContext } from "../../services/context";
import { priceFor } from "../data/data.service";

// What the agent can do to transactions that moves money (ADR 0006): record a purchase that happened outside
// the app, delete a transaction (refunding it when it had been charged), confirm a pending one, and apply a
// provider's late status change. Every balance change is one atomic repository call, a transaction is claimed
// with a conditional update before money moves for it, and a failure after the money moved moves it back.

const CATEGORIES = ["airtime", "data", "cables", "electricity", "education"];

export interface ManualTransactionInput {
	category: string;
	/** the id of the person the purchase is recorded for */
	user: string;
	network?: string;
	amount?: number | string;
	phone?: string;
	type?: string;
	smartCardNo?: string;
	productsCode?: string;
	packagename?: string;
	disco?: string;
	phoneNumber?: string;
	meterNo?: string;
	planId?: number | string;
	reference?: string;
	numberOfPin?: number | string;
	token?: string;
	unit?: string;
}

interface Plan {
	/** what the person's wallet is charged */
	amount: number;
	serial: { code: string; type: string };
	/** the transaction's own fields (type, properties, description, profit ...) */
	transaction: Record<string, unknown>;
	history: { usage: string; description: string };
	message: string;
	/** education: the PINs handed over */
	pinIds?: unknown[];
}

const missing = (msg: string, param: string) => ({ msg, param });

/** The checks the agent's form needs, per category (the messages and params are the API's long-standing ones). */
function problemsWith(input: ManualTransactionInput, usecase: any) {
	const { category, amount, network, phone, type, reference } = input;
	const e: { msg: string; param: string }[] = [];
	const badAmount = () =>
		e.push(
			missing("Invalid amount, kindle double check", "amount") // sic
		);
	if (category === "airtime") {
		if (!network) e.push(missing("Network required", "network"));
		if (!reference) e.push(missing("Reference required", "network"));
		if (!phone) e.push(missing("Phone number required", "network"));
		if (!amount) e.push(missing("Amount required", "network"));
		if (Number(amount) <= 0) badAmount();
		if (usecase?.airtimeMini > Number(amount))
			e.push(
				missing(
					`Minimum amount that can be initiated is NGN ${numberWithCommas(Number(usecase?.airtimeMini).toFixed(2))}`,
					"airtimeMini"
				)
			);
		if (usecase?.airtimeMax < Number(amount))
			e.push(
				missing(
					`Maximum amount that can be initiated is NGN ${numberWithCommas(Number(usecase?.airtimeMax).toFixed(2))}`,
					"airtimeMax"
				)
			);
	}
	if (category === "data") {
		if (!reference) e.push(missing("Reference required", "network"));
		if (!network) e.push(missing("Network required", "network"));
		if (!phone) e.push(missing("Phone number required", "network"));
		if (!input.planId) e.push(missing("Plan required", "planId"));
	}
	if (category === "cables") {
		if (!type) e.push(missing("Cable type required", "type"));
		if (!input.smartCardNo)
			e.push(missing("Smart card Number required", "smartCardNo"));
		if (type?.toUpperCase() !== "STARTIMES") {
			if (!input.productsCode)
				e.push(missing("Product code required", "productsCode"));
			if (!input.packagename)
				e.push(missing("Package name required", "packagename"));
		} else {
			if (!amount) e.push(missing("Amount required", "amount"));
			if (Number(amount) <= 0) badAmount();
		}
		if (!reference) e.push(missing("Reference required", "network"));
	}
	if (category === "electricity") {
		if (!type) e.push(missing("Electricity type required", "type"));
		if (!input.meterNo) e.push(missing("Meter Number required", "meterNo"));
		if (!input.disco) e.push(missing("Disco code required", "disco"));
		if (!input.phoneNumber)
			e.push(missing("Phone number required", "phoneNumber"));
		if (!input.token)
			e.push(missing("Electricty token required", "phoneNumber"));
		if (!input.unit) e.push(missing("Electricty unit required", "phoneNumber"));
		if (!reference) e.push(missing("Reference required", "network"));
		if (!amount) e.push(missing("Amount required", "network"));
		if (Number(amount) <= 0) badAmount();
	}
	if (category === "education") {
		if (!type) e.push(missing("Education type required", "amount"));
		if (!input.numberOfPin)
			e.push(missing("Number of Pin required", "numberOfPin"));
	}
	return e;
}

/** The provider's catalogue as the agent's own provider account sees it. */
async function agentCatalogue(path: string) {
	try {
		const res = await axios.get(`/api/v1/${path}`, {
			baseURL: process.env?.HONOURWORLD_API_ENDPOINT,
			headers: { Authorization: `Bearer ${process.env.HONOURWORLD_API_KEY}` },
		});
		return res?.data;
	} catch (error) {
		console.log({ errorAPI: error.response?.data });
		const er = error?.response?.data?.message
			? error?.response?.data?.message
			: error?.message;
		throw new ServiceError(
			400,
			er === "Server Error"
				? "Service currently unavailable, try again later"
				: er,
			"honourworld"
		);
	}
}

const successData = (input: ManualTransactionInput, extra = {}) => ({
	code: 200,
	reference: input.reference,
	message: "successful",
	...extra,
});

async function planFor(
	ctx: ActorContext,
	input: ManualTransactionInput,
	person: any
): Promise<Plan> {
	const { category, network, phone, type } = input;

	if (category === "airtime") {
		const data = await agentCatalogue("get/networks");
		const networks = data?.message?.split(",")?.map(item => item?.trim());
		if (!networks?.find(item => item === network))
			throw new ServiceError(400, "Network Plan not found", "network");
		return {
			amount: Number(input.amount),
			serial: { code: "TN|A", type: "airtime" },
			transaction: {
				type: "airtime",
				properties: {
					network,
					amount: input.amount,
					phone,
					resData: successData(input),
				},
				description: `${network} airtime purchase of NGN ${input.amount} for ${phone} agent input`,
			},
			history: {
				usage: "airtime",
				description: "airtime purchase agent input",
			},
			message: `Airtime purchase NGN ${numberWithCommas(Number(input.amount).toFixed(2))} for ${phone} successful`,
		};
	}

	if (category === "data") {
		const catalogue = await agentCatalogue("get/data/plans");
		const plan = catalogue?.find?.(
			item =>
				item?.network === network &&
				Number(item?.planId) === Number(input.planId)
		);
		if (!plan) throw new ServiceError(400, "Data Plan not found(1)");
		const own = await dataPlanRepository.findByNetworkAndPlan(
			network,
			input.planId
		);
		if (!own) throw new ServiceError(400, "Data Plan not found(2)");
		const price = Number(priceFor(person?.privilege, own, plan));
		return {
			amount: price,
			serial: { code: "TN|D", type: "data" },
			transaction: {
				type: "data",
				properties: {
					phone,
					network,
					planId: input.planId,
					amount: price,
					resData: successData(input),
				},
				description: `${network} Data purchase of NGN ${price} for ${phone} | ${plan?.validity} | ${plan?.allowance} agent input`,
				profit: price - Number(plan?.price),
			},
			history: {
				usage: "data",
				description: `${network} ${plan?.allowance} Data purchase agent input`,
			},
			message: `${network} Data purchase NGN ${numberWithCommas(price.toFixed(2))} for ${phone} | ${plan?.validity} | ${plan?.allowance} successful`,
		};
	}

	if (category === "cables") {
		const startimes = type?.toUpperCase() === "STARTIMES";
		let found: any;
		if (!startimes) {
			const groups = await agentCatalogue("fetch/packages");
			let group: any;
			for (const g of groups ?? [])
				if (g?.[0]?.name?.toLowerCase()?.includes(type?.toLowerCase()))
					group = g;
			found = group?.find?.(
				item =>
					item?.name === input.packagename && item?.code === input.productsCode
			);
			if (!found) throw new ServiceError(400, "Cable Plan not found", "cables");
		}
		const price = Number(startimes ? input.amount : found?.price);
		return {
			amount: price,
			serial: { code: "TN|C", type: "cables" },
			transaction: {
				type: "cables",
				properties: {
					type,
					smartCardNo: input.smartCardNo,
					amount: startimes ? input.amount : found?.price,
					productsCode: input.productsCode,
					packagename: input.packagename,
					resData: successData(input),
				},
				description: `${type} cable purchase of NGN ${price} ${startimes ? "" : `of ${input.packagename}`} for ${input.smartCardNo} agent input`,
			},
			history: {
				usage: "cables",
				description: `${input.packagename} agent input`,
			},
			message: `Cables purchase NGN ${numberWithCommas(price.toFixed(2))} ${startimes ? "" : `of ${input.packagename}`} to ${input.smartCardNo} successful`,
		};
	}

	if (category === "electricity") {
		const discos = await agentCatalogue("disco/types");
		if (!discos?.find?.(item => item?.includes(input.disco)))
			throw new ServiceError(400, "Electricity Plan not found");
		return {
			amount: Number(input.amount),
			serial: { code: "TN|E", type: "electricity" },
			transaction: {
				type: "electricity",
				properties: {
					type,
					disco: input.disco,
					phoneNumber: input.phoneNumber,
					amount: input.amount,
					meterNo: input.meterNo,
					resData: successData(input, { token: input.token, unit: input.unit }),
				},
				description: `${input.disco} ${type?.toLowerCase()} electricity purchase of NGN ${input.amount} for ${input.meterNo} agent input`,
			},
			history: {
				usage: "electricity",
				description: `${input.disco} electricity purchase agent input`,
			},
			message: `${input.disco} ${type?.toLowerCase()} electricty purchase NGN ${numberWithCommas(Number(input.amount).toFixed(2))} for ${input.meterNo} successful`,
		};
	}

	// education: PINs the agent holds in stock for a plan (`type` is the plan's id)
	const count = Number(input.numberOfPin);
	if (!(count > 0))
		throw new ServiceError(
			400,
			"Invalid number of pin(s), kindly double check",
			"numberOfPin"
		);
	const plan: any = await educationRepository.findPlan(type, ctx.domain);
	if (!plan) throw new ServiceError(400, "Education Plan not found");
	if (plan?.enabler !== "enable")
		throw new ServiceError(
			400,
			"This service is currently not available, please try again later",
			"education"
		);
	const stock = await educationRepository.findUnsoldPins(type, ctx.domain);
	// as before, the price follows the AGENT's privilege and the plan's `reseller_price` (the plan stores
	// `resellerPrice`, so that branch never finds a value and the plain price applies: see ISS-0029)
	const unit =
		ctx.user?.privilege === "user"
			? Number(plan?.price)
			: plan?.reseller_price
				? Number(plan?.reseller_price)
				: Number(plan?.price);
	if (count > stock.length)
		throw new ServiceError(400, "", undefined, [
			{
				msg:
					ctx.user?.privilege === "agent"
						? `Insuffient exam pin: ${stock.length} available`
						: "Service currently not available, please try again later",
				param: "numberOfPin",
			},
		]);
	const chosen = stock.slice(0, count);
	const total = unit * count;
	const resData = {
		code: 200,
		reference: `EDUCATION|${plan?.type?.toUpperCase()}|${getUniquePasscode(15)?.toUpperCase()}`,
		message: "Payment successful",
		pin: chosen.map(item => item?.pin),
	};
	return {
		amount: total,
		serial: { code: "TN|E", type: "education" },
		pinIds: chosen.map(item => item?._id),
		transaction: {
			type: "education",
			properties: {
				amount: unit,
				numberOfPin: input.numberOfPin,
				mainAmount: total,
				resData,
				type: plan?.type,
				pin: resData.pin,
			},
			description: `${plan?.type} education purchase NGN ${unit} for ${input.numberOfPin} pin(s) agent input`,
		},
		history: {
			usage: "education",
			description: "education purchase agent input",
		},
		message: `Education purchase NGN ${numberWithCommas(Number(unit).toFixed(2))} for ${input.numberOfPin} pin(s) successful`,
	};
}

/**
 * The agent records a purchase that happened outside the app: the person's wallet is charged, and the
 * transaction and its wallet history are written, marked as entered by the agent. The charge is not refused
 * when the wallet holds less (it is the agent's record of something already delivered): the balance can go
 * negative.
 */
export async function recordManualTransaction(
	ctx: ActorContext,
	input: ManualTransactionInput,
	isValidId: (id: string) => boolean
) {
	if (!CATEGORIES.includes(input.category))
		throw new ServiceError(400, "", undefined, [
			{
				msg: "Category type not valid",
				param: "category",
				suggestions: CATEGORIES,
			},
		]);
	if (!isValidId(input.user))
		throw new ServiceError(400, "User not valid", "user");
	const person = await userRepository.findById(input.user);
	if (!person) throw new ServiceError(400, "User not found", "user");
	const problems = problemsWith(input, await configRepository.useCase());
	if (problems.length > 0) throw new ServiceError(400, "", undefined, problems);
	if (!(await walletRepository.findByUser(person._id)))
		throw new ServiceError(404, "User wallet not found", "user");

	const plan = await planFor(ctx, input, person);

	let soldPins = false;
	let charged = false;
	let transaction: any;
	let history: any;
	try {
		if (plan.pinIds) {
			const got = await educationRepository.markSold(plan.pinIds, person._id);
			soldPins = got > 0;
			if (got < plan.pinIds.length)
				throw new ServiceError(400, "", undefined, [
					{
						msg: "Service currently not available, please try again later",
						param: "numberOfPin",
					},
				]);
		}
		const after = await walletRepository.add(
			person._id,
			ctx.domain,
			"available",
			-plan.amount
		);
		charged = true;
		const balance = balanceOf(after, ctx.domain, "available");
		const base = {
			user: person._id,
			domain: ctx.domain,
			channel: ctx.channel,
			prevBalance: balance + plan.amount,
			balance,
			case: "manual",
		};
		transaction = await transactionRepository.create({
			...base,
			...plan.transaction,
			item_id: await transactionRepository.nextSerial(plan.serial.code, {
				user: person._id,
				type: plan.serial.type,
			}),
			reference: input.reference ? input.reference : getUniquePasscode(10),
			statusText: "success",
			charged: true,
			amount: plan.amount,
		});
		history = await walletHistoryRepository.create({
			...base,
			transaction: transaction._id,
			usage: plan.history.usage,
			description: plan.history.description,
			amount: plan.amount,
			item_id: await walletHistoryRepository.nextSerial("WH|W", {
				user: person._id,
				title: "wallet",
			}),
		});
	} catch (error) {
		if (history) await walletHistoryRepository.remove(history._id);
		if (transaction) await transactionRepository.remove(transaction._id);
		if (charged)
			await walletRepository.add(
				person._id,
				ctx.domain,
				"available",
				plan.amount
			);
		if (soldPins && plan.pinIds)
			await educationRepository.markUnsold(plan.pinIds, person._id);
		throw error;
	}
	return { transaction, message: plan.message };
}

// ---- deleting ----------------------------------------------------------------------------------------------------

/**
 * Deletes a transaction and its wallet history. With `refund`, the money the transaction took is given back
 * first and a "Reversal" history is written. The transaction is deleted before the refund so only one of two
 * simultaneous deletes refunds; if the refund cannot be completed the transaction is put back.
 * Returns false when somebody else had already deleted it.
 */
export async function deleteTransaction(
	ctx: ActorContext,
	trans: any,
	refund: boolean
): Promise<boolean> {
	if (!refund) {
		await transactionRepository.remove(trans._id);
		await walletHistoryRepository.removeForTransaction(trans._id);
		return true;
	}
	const removed = await transactionRepository.remove(trans._id);
	if (!removed) return false;
	const amount = Number(trans.amount);
	const original = await walletHistoryRepository.findForTransaction(trans._id);
	let reversal: any;
	let credited = false;
	try {
		const after = await walletRepository.credit(trans.user, "live", amount);
		if (!after) throw new ServiceError(404, "User wallet not found", "user");
		credited = true;
		reversal = await walletHistoryRepository.create({
			user: trans.user,
			amount,
			item_id: await walletHistoryRepository.nextSerial("WH|R", {
				user: trans.user,
				type: original?.title,
			}),
			domain: ctx.domain,
			channel: ctx.channel,
			usage: original?.usage,
			description: `Reversal ${trans.description}`,
			prevBalance: balanceOf(after, "live", "available") - amount,
			balance: balanceOf(after, "live", "available"),
			type: "credit",
			case: "manual",
		});
		await walletHistoryRepository.removeForTransaction(trans._id);
	} catch (error) {
		if (reversal) await walletHistoryRepository.remove(reversal._id);
		if (credited) await walletRepository.credit(trans.user, "live", -amount);
		await transactionRepository.create(
			typeof removed.toObject === "function" ? removed.toObject() : removed
		);
		throw error;
	}
	return true;
}

// ---- confirming or failing a pending transaction ------------------------------------------------------------

/**
 * A pending transaction (the provider's status code 400) is either already paid for (the provider accepted the
 * order and the person was charged when they bought it) or not (the provider refused it with "retry later" and
 * the person was refunded). `isCharged` says which; confirming or failing moves money only as far as that needs.
 */

/** Gives a transaction's amount back to the person and records it on the wallet history. */
async function refundTransaction(trans: any, amount: number, via: string) {
	const after = await walletRepository.credit(trans.user, "live", amount);
	if (!after) throw new ServiceError(404, "User wallet not found", "user");
	const balance = balanceOf(after, "live", "available");
	const history = await walletHistoryRepository.findForTransaction(trans._id);
	if (history)
		await walletHistoryRepository.update(history._id, {
			prevBalance: balance - amount,
			balance,
			case: via,
			type: "credit",
		});
	return balance;
}

/**
 * The agent confirms a pending transaction: it becomes successful. If the person had not been charged (it had
 * been refunded when the provider said "retry later") they are charged now; if they had already paid, nothing
 * moves. The transaction is claimed with a conditional update first, so confirming twice at the same moment
 * changes it once. Returns false when it was no longer pending.
 */
export async function confirmPending(trans: any): Promise<boolean> {
	const claimed = await transactionRepository.changeIf(
		trans._id,
		{ "properties.resData.code": 400 },
		{
			status: true,
			charged: true,
			statusText: "successful",
			code: 200,
			case: "manual",
			description: `Reversal ${trans.description}`,
			properties: {
				...trans.properties,
				resData: { ...trans.properties?.resData, code: 200 },
			},
		}
	);
	if (!claimed) return false;
	if (isCharged(claimed)) return true; // already paid for: only its state changes

	const amount = Number(trans.amount);
	let charged = false;
	try {
		const after = await walletRepository.add(
			trans.user,
			"live",
			"available",
			-amount
		);
		if (!after) throw new ServiceError(404, "User wallet not found", "user");
		charged = true;
		const balance = balanceOf(after, "live", "available");
		await transactionRepository.update(trans._id, {
			balance,
			prevBalance: balance + amount,
		});
		const history = await walletHistoryRepository.findForTransaction(trans._id);
		if (history)
			await walletHistoryRepository.update(history._id, {
				prevBalance: balance + amount,
				balance,
				case: "manual",
			});
	} catch (error) {
		if (charged)
			await walletRepository.add(trans.user, "live", "available", amount);
		await transactionRepository.update(trans._id, restoreFields(claimed));
		throw error;
	}
	return true;
}

/** The fields a claim changed, as they were, for putting a transaction back when what followed failed. */
const restoreFields = (claimed: any) => ({
	status: claimed.status,
	charged: claimed.charged,
	statusText: claimed.statusText,
	code: claimed.code,
	case: claimed.case,
	description: claimed.description,
	properties: claimed.properties,
});

/**
 * The agent fails a pending transaction. If the person had already paid for it they get the money back; if they
 * had been refunded already, only the record changes. Claimed like the others, so failing twice refunds once.
 * Returns false when it was no longer pending.
 */
export async function failPending(trans: any): Promise<boolean> {
	const claimed = await transactionRepository.changeIf(
		trans._id,
		{ "properties.resData.code": 400 },
		{
			status: false,
			charged: false,
			statusText: "failed",
			code: 300,
			case: "manual",
			properties: {
				...trans.properties,
				resData: { ...trans.properties?.resData, code: 300 },
			},
		}
	);
	if (!claimed) return false;
	if (!isCharged(claimed)) return true;
	try {
		await refundTransaction(trans, Number(trans.amount), "manual");
	} catch (error) {
		await transactionRepository.update(trans._id, restoreFields(claimed));
		throw error;
	}
	return true;
}

// ---- the provider's late status change ---------------------------------------------------------------------

export interface ProviderUpdate {
	reference?: string;
	code?: number | string;
	message?: string;
	data_pin?: unknown;
	token?: unknown;
	unit?: unknown;
	voucher?: unknown;
	[key: string]: unknown;
}

/**
 * The provider tells us a transaction's status changed. Delivered -> not delivered gives the money back;
 * anything -> delivered charges the person unless they had already paid (a pending purchase they were charged
 * for); pending or failed -> failed refunds a person who had paid. Each change is claimed with a conditional
 * update on the code it started from, so the same callback delivered twice at the same moment moves the money
 * once. Extra delivery details (token, units, PIN, voucher) are stored together with the callback: before, each
 * was stored by a separate update built from the old record, so only the last one survived.
 */
export async function applyProviderUpdate(trans: any, data: ProviderUpdate) {
	const was = trans?.code?.toString();
	const now = data?.code?.toString();
	if (was === now) return;
	const amount = Number(trans.amount);

	if (was === "200" && now !== "200") {
		const claimed = await transactionRepository.changeIf(
			trans._id,
			{ code: 200 },
			{
				statusText: data?.message || "failed",
				properties: { ...trans.properties, resData: data },
				code: data?.code || 300,
				case: "webhook",
				status: false,
				charged: false,
			}
		);
		if (!claimed) return;
		await refundTransaction(trans, amount, "webhook");
		return;
	}

	if (was !== "200" && now === "200") {
		const details: Record<string, unknown> = {};
		for (const key of ["data_pin", "token", "unit", "voucher"])
			if (data?.[key]) details[key] = data[key];
		const claimed = await transactionRepository.changeIf(
			trans._id,
			{ code: { $ne: 200 } },
			{
				statusText: data?.message || "successful",
				properties: { ...trans.properties, resData: data, ...details },
				code: data?.code || 200,
				case: "webhook",
				status: true,
				charged: true,
			}
		);
		if (!claimed) return;
		if (isCharged(claimed)) return; // they paid when they bought it: only the state changes
		const after = await walletRepository.add(
			trans.user,
			"live",
			"available",
			-amount
		);
		const balance = balanceOf(after, "live", "available");
		const history = await walletHistoryRepository.findForTransaction(trans._id);
		if (history)
			await walletHistoryRepository.update(history._id, {
				prevBalance: balance + amount,
				balance,
				case: "webhook",
				type: "debit",
			});
		return;
	}

	// not delivered before and not delivered now: pending, or failed. A purchase that fails after the person paid
	// for it (pending -> failed) gives their money back; one that was already refunded only changes the record.
	const failedNow = now !== "400";
	const claimed = await transactionRepository.changeIf(
		trans._id,
		{ code: trans.code },
		{
			statusText: data?.message || "failed",
			properties: { ...trans.properties, resData: data },
			code: data?.code || 300,
			case: "webhook",
			...(failedNow ? { status: false, charged: false } : {}),
		}
	);
	if (!claimed) return;
	if (failedNow && isCharged(claimed))
		await refundTransaction(trans, amount, "webhook");
}

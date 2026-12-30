import moment from "moment";
import { getUniquePasscode, numberWithCommas } from "../../lib/api-helpers";
import { serialPrefix } from "../../lib/brand";
import { ServiceError } from "../../lib/service-error";
import { checkWalletPin } from "../../lib/wallet-pin";
import { inTransaction } from "../../lib/transaction";
import type { ActorContext } from "../../services/context";
import { isEmployee } from "../../../shared/staff";
import { bonusRepository } from "../../repositories/bonus.repository";
import { pendingHistoryRepository } from "../../repositories/pending-history.repository";
import { userRepository } from "../../repositories/user.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
	type Pocket,
} from "../../repositories/wallet.repository";

// Everything in the wallet module that moves money between or into wallets by a person's decision (ADR 0006):
// sweeping a bonus into the spendable balance, the agent's bonuses, manual top-ups and deductions, transfers
// between users, and the agent's approval of fundings that were held. Each balance change is one atomic
// repository call (ISS-0025), the history records the balance the database reports, and the balance change and
// its records are ONE unit of work (ADR 0014): kept together or not at all. The bonus to many people is the
// exception: it can touch every wallet on the site, too much for one unit of work, so it still undoes by hand.

export type { ActorContext };

const ID_TYPES = ["wallet", "email", "telephone"];
const USER_CATEGORIES = ["agent", "user", "reseller", "topuser"];
const SERIAL_CODE: Record<Pocket, string> = {
	available: "W",
	bonus: "B",
	referral: "R",
	commission: "C",
};

const invalidAmount = () =>
	new ServiceError(400, "Invalid amount, kindly double check", "amount");

/** The next wallet-history serial for a user's pocket ("wallet" is the title of the spendable balance). */
export const historySerial = (userId: unknown, pocket: Pocket) =>
	walletHistoryRepository.nextSerial(
		serialPrefix(`WH|${SERIAL_CODE[pocket]}`),
		{
			user: userId,
			title: pocket === "available" ? "wallet" : pocket,
			createdAt: {
				$gte: moment(moment().subtract(24, "hours")).toISOString(),
			},
		}
	);

/** Finds a person and their wallet by wallet ID, e-mail or telephone, as the wallet forms ask for them. */
async function findAccount(type: string, id: string) {
	if (!ID_TYPES.includes(type))
		throw new ServiceError(400, "ID type not", "type", [
			{ msg: "ID type not valid", param: "type", suggestions: ID_TYPES },
		]);
	if (type === "wallet") {
		const wallet = await walletRepository.findByWalletId(id);
		if (!wallet)
			throw new ServiceError(404, "User wallet ID not found", "user");
		return { user: await userRepository.findById(wallet.user), wallet };
	}
	const user =
		type === "email"
			? await userRepository.findByEmail(id)
			: await userRepository.findByTelephone(id);
	if (!user) throw new ServiceError(404, "User not found", "user");
	return { user, wallet: await walletRepository.findByUser(user._id) };
}

// ---- opening a wallet ---------------------------------------------------------------------------------------------

const randomWalletId = () => getUniquePasscode(10);

/**
 * Opens a person's wallet. The wallet ID is the last ten digits of their telephone number, or a random ten
 * digits when that is taken (or there is no telephone). Returns the new wallet; rejects when the person
 * already has one.
 */
export async function openWallet(userId: unknown, telephone?: string) {
	let walletId = telephone ? String(telephone).slice(-10) : randomWalletId();
	while (await walletRepository.findByWalletId(walletId))
		walletId = randomWalletId();
	return walletRepository.create(userId, walletId);
}

// ---- bonus, referral and commission into the spendable balance -----------------------------------------------

/** Moves everything in a pocket to the spendable balance. Returns how much moved. */
export async function moveToAvailable(
	ctx: ActorContext,
	pocket: Exclude<Pocket, "available">
): Promise<number> {
	if (ctx.domain === "test")
		throw new ServiceError(
			400,
			"This service not available for test channel",
			"domain"
		);
	const userId = ctx.user._id;
	return inTransaction(async () => {
		const { wallet, moved } = await walletRepository.sweepToAvailable(
			userId,
			"live",
			pocket
		);
		if (!moved)
			throw new ServiceError(400, `You do not have any ${pocket} available`);

		const availableAfter = balanceOf(wallet, "live", "available");
		const description = `Moved ${pocket} to available amount`;
		await walletHistoryRepository.create({
			user: userId,
			prevBalance: moved,
			balance: 0,
			type: "debit",
			title: pocket,
			usage: pocket,
			deviceProperties: ctx.deviceInfo,
			description,
			amount: moved,
			item_id: await historySerial(userId, pocket),
		});
		await walletHistoryRepository.create({
			user: userId,
			prevBalance: availableAfter - moved,
			balance: availableAfter,
			type: "credit",
			title: "wallet",
			deviceProperties: ctx.deviceInfo,
			usage: "fund",
			description,
			amount: moved,
			item_id: await historySerial(userId, "available"),
		});
		return moved;
	});
}

// ---- the agent's bonuses ----------------------------------------------------------------------------------------

export interface BonusInput {
	amount: number | string;
	/** one person; otherwise `category`, otherwise everybody */
	user?: string;
	category?: string;
	title?: string;
	description?: string;
}

/** Gives a bonus to one person, to everyone of a privilege, or to everybody. Returns the bonus record. */
export async function giveBonus(
	ctx: ActorContext,
	input: BonusInput,
	isValidId: (id: string) => boolean
) {
	const amount = Number(input.amount);
	if (!(amount > 0)) throw invalidAmount();

	let users: any[];
	if (input.user) {
		if (!isValidId(input.user))
			throw new ServiceError(404, "User not found", "user");
		const found = await userRepository.findById(input.user);
		if (!found) throw new ServiceError(404, "User not found");
		users = [found];
	} else if (input.category) {
		if (!USER_CATEGORIES.includes(input.category))
			throw new ServiceError(404, "Invalid user category", undefined, [
				{
					msg: "Invalid user category",
					param: "category",
					suggestions: USER_CATEGORIES,
				},
			]);
		users = await userRepository.findByPrivilege(input.category);
	} else
		// a bonus for everybody is for the customers and the site's own account, not for the employees
		users = (await userRepository.findByPrivilege()).filter(
			person => !isEmployee(person)
		);

	const given: { user: unknown; history?: unknown }[] = [];
	try {
		for (const person of users) {
			const after = await walletRepository.add(
				person._id,
				ctx.domain,
				"bonus",
				amount
			);
			if (!after) continue; // someone without a wallet yet has nothing to add to
			const entry: { user: unknown; history?: unknown } = { user: person._id };
			given.push(entry);
			const balance = balanceOf(after, ctx.domain, "bonus");
			const history = await walletHistoryRepository.create({
				user: person._id,
				prevBalance: balance - amount,
				balance,
				type: "credit",
				deviceProperties: ctx.deviceInfo,
				title: "bonus",
				usage: input.title ? input.title : "bonus",
				description: input.description
					? input.description
					: "Agent bonus to users",
				amount,
				item_id: await historySerial(person._id, "bonus"),
				domain: ctx.domain,
				channel: ctx.channel,
			});
			entry.history = history._id;
		}
		return await bonusRepository.create({
			title: input.title,
			amount,
			recipients: users,
			description: input.description,
			user: ctx.user._id,
			deviceProperties: ctx.deviceInfo,
			category: input.user ? "single" : input.category ? input.category : "all",
			domain: ctx.domain,
		});
	} catch (error) {
		for (const entry of given) {
			if (entry.history) await walletHistoryRepository.remove(entry.history);
			await walletRepository.add(entry.user, ctx.domain, "bonus", -amount);
		}
		throw error;
	}
}

// ---- the agent's manual top-up and deduction -----------------------------------------------------------------

export interface AccountAmountInput {
	amount: number | string;
	/** the wallet ID, e-mail or telephone, as `type` says */
	user: string;
	type: string;
	pin?: string;
}

/** The agent credits a person's wallet by hand (after a bank transfer, say). */
export async function topUpWallet(
	ctx: ActorContext,
	input: AccountAmountInput
) {
	const { user: person, wallet } = await findAccountChecked(input);
	const amount = Number(input.amount);

	const history = await inTransaction(async () => {
		const after = await walletRepository.credit(
			wallet.user,
			ctx.domain,
			amount
		);
		const balance = balanceOf(after, ctx.domain, "available");
		const written = await walletHistoryRepository.create({
			user: wallet.user,
			prevBalance: balance - amount,
			balance,
			type: "credit",
			deviceProperties: ctx.deviceInfo,
			description: "Manual wallet funding by the agent",
			amount,
			case: "manual",
			domain: ctx.domain,
			channel: ctx.channel,
			item_id: await historySerial(person?._id, "available"),
			data: input,
		});
		await pendingHistoryRepository.create({
			data: input,
			user: wallet.user,
			amount,
			statusText: "successful",
			status: true,
			type: "manual",
			action: "approved",
			wallet: written._id,
			provider: "manual",
		});
		return written;
	});
	return { history, person, amount };
}

/**
 * The agent takes money out of a person's wallet by hand. As before, this is not refused when the wallet holds
 * less than the amount: the balance goes negative (a debt), and the person cannot buy until it is cleared.
 */
export async function debitUserWallet(
	ctx: ActorContext,
	input: AccountAmountInput
) {
	const { user: person, wallet } = await findAccountChecked(input);
	const amount = Number(input.amount);

	const history = await inTransaction(async () => {
		const after = await walletRepository.credit(
			wallet.user,
			ctx.domain,
			-amount
		);
		const balance = balanceOf(after, ctx.domain, "available");
		return walletHistoryRepository.create({
			user: wallet.user,
			prevBalance: balance + amount,
			balance,
			type: "debit",
			deviceProperties: ctx.deviceInfo,
			description: "Manual wallet deduction by the agent",
			amount,
			case: "manual",
			domain: ctx.domain,
			channel: ctx.channel,
			item_id: await historySerial(person?._id, "available"),
			data: input,
		});
	});
	return { history, person, amount };
}

async function findAccountChecked(input: AccountAmountInput) {
	if (!ID_TYPES.includes(input.type))
		throw new ServiceError(400, "ID type not", "type", [
			{ msg: "ID type not valid", param: "type", suggestions: ID_TYPES },
		]);
	if (!(Number(input.amount) > 0)) throw invalidAmount();
	const account = await findAccount(input.type, input.user);
	if (!account.wallet)
		throw new ServiceError(404, "User wallet ID not found", "user");
	return account;
}

// ---- transfers between people ------------------------------------------------------------------------------------

const insufficientBalance = () =>
	new ServiceError(400, "Insuffient wallet balance");

/**
 * One person sends money to another. With the agent's "auto fund" on, the money moves now; otherwise both
 * histories are written as pending and nothing moves until the agent approves (resolvePending).
 */
export async function transferFunds(
	ctx: ActorContext,
	input: AccountAmountInput,
	usecase: any
) {
	if (!ID_TYPES.includes(input.type))
		throw new ServiceError(400, "ID type not", "type", [
			{ msg: "ID type not valid", param: "type", suggestions: ID_TYPES },
		]);
	const amount = Number(input.amount);
	if (!(amount > 0)) throw invalidAmount();
	if (usecase?.cardFundingMini > amount)
		throw new ServiceError(
			400,
			`Minimum amount that can be initiated is NGN ${numberWithCommas(
				Number(usecase?.cardFundingMini).toFixed(2)
			)}`,
			"cardFundingMini"
		);
	if (usecase?.cardFundingMax < amount)
		throw new ServiceError(
			400,
			`Maximum amount that can be initiated is NGN ${numberWithCommas(
				Number(usecase?.cardFundingMax).toFixed(2)
			)}`,
			"cardFundingMax"
		);

	const { user: recipient, wallet: recipientWallet } = await findAccount(
		input.type,
		input.user
	);
	const senderId = ctx.user._id;
	if (recipient?._id?.toString() === senderId?.toString())
		throw new ServiceError(
			404,
			"Request denied, you cannot transfer to yourself",
			"user"
		);
	if (!recipientWallet)
		throw new ServiceError(404, "User wallet ID not found", "user");

	const senderWallet = await walletRepository.findByUser(senderId);
	if (ctx.channel !== "api" && senderWallet?.wallet_pin) {
		if (!input.pin)
			throw new ServiceError(
				400,
				"Wallet transaction pin required",
				"wallet_pin"
			);
		await checkWalletPin(senderId, senderWallet.wallet_pin, input.pin);
	}
	// as before, a transfer must leave something behind: the whole balance cannot be sent
	if (!(balanceOf(senderWallet, ctx.domain, "available") > amount))
		throw insufficientBalance();

	const now = usecase?.autoFund === "enable";
	const outgoing = await inTransaction(async () => {
		let senderBefore = balanceOf(senderWallet, ctx.domain, "available");
		let recipientBefore = balanceOf(recipientWallet, ctx.domain, "available");
		if (now) {
			const taken = await walletRepository.debit(senderId, ctx.domain, amount);
			if (!taken) throw insufficientBalance(); // spent elsewhere between the check and now
			const given = await walletRepository.credit(
				recipientWallet.user,
				ctx.domain,
				amount
			);
			senderBefore = balanceOf(taken, ctx.domain, "available") + amount;
			recipientBefore = balanceOf(given, ctx.domain, "available") - amount;
		}

		const state = {
			status: now,
			statusText: now ? "funded" : "pending",
			domain: ctx.domain,
			channel: ctx.channel,
			deviceProperties: ctx.deviceInfo,
			amount,
			data: input,
		};
		const sent = await walletHistoryRepository.create({
			...state,
			user: senderId,
			prevBalance: senderBefore,
			balance: senderBefore - amount,
			type: "debit",
			description: `Fund transfer to ${recipient?.lastName} ${recipient?.firstName}`,
			item_id: await historySerial(senderId, "available"),
		});
		const received = await walletHistoryRepository.create({
			...state,
			user: recipientWallet.user,
			prevBalance: recipientBefore,
			balance: recipientBefore + amount,
			type: "credit",
			description: `Fund transfer by ${ctx.user?.lastName} ${ctx.user?.firstName}`,
			item_id: await historySerial(recipientWallet.user, "available"),
		});
		await pendingHistoryRepository.create({
			data: [sent._id, received._id],
			user: senderId,
			amount,
			statusText: "successful",
			status: true,
			type: "transfer",
			action: now ? "approved" : "pending",
			wallet: sent._id,
			wallet2: received._id,
			provider: "wallet",
		});
		return sent;
	});
	return { history: outgoing, recipient, amount, funded: now };
}

// ---- the agent's decision on a held funding or transfer -----------------------------------------------------

/**
 * Approves a held funding or transfer (the money moves now), or declines a held transfer (nothing moves).
 * The decision is claimed with a conditional update inside the same unit of work as the money, so two approvals
 * at once cannot both credit, and a failure half-way leaves the funding undecided.
 */
export async function resolvePending(id: unknown, decline: boolean) {
	const held = await pendingHistoryRepository.findById(id);
	if (!held) throw new ServiceError(404, "Pending history not found", "id");
	if (!held?.statusText?.toLowerCase()?.includes("success"))
		throw new ServiceError(
			400,
			"Pending history transaction initially not successful",
			"id"
		);
	const already = (action: string) =>
		new ServiceError(400, `Wallet pending history already ${action}`, "action");
	if (held?.action === "approved") throw already("approved");
	if (held?.action === "declined") throw already("declined");
	if (decline && held?.type !== "transfer")
		throw new ServiceError(
			400,
			"Decline is only available for Wallet to wallet pending history",
			"decline"
		);

	const isTransfer = held?.type === "transfer";
	let histories: any[] = [];
	if (isTransfer)
		histories = await walletHistoryRepository.findByIds(held?.data);
	else {
		// a funding a provider reported keeps the id of its history; an older record is found by the provider's reference
		let found: PromiseLike<any> | null = null;
		if (held?.wallet) found = walletHistoryRepository.findById(held.wallet);
		else if (held?.type === "virtual")
			found = walletHistoryRepository.findByData(
				"transactionReference",
				held?.data?.transactionReference
			);
		else if (held?.type === "card")
			found =
				held?.provider === "flutterwave"
					? walletHistoryRepository.findByData("flw_ref", held?.data?.flw_ref)
					: walletHistoryRepository.findByData(
							"reference",
							held?.data?.reference
						);
		const history = found ? await found : null;
		if (!history)
			throw new ServiceError(404, "Pending history not found", "id");
		histories = [history];
	}
	if (histories.length === 0)
		throw new ServiceError(404, "Pending history not found", "id");
	const first = histories[0]?.statusText?.toLowerCase();
	if (first?.includes("funded"))
		throw new ServiceError(
			isTransfer ? 400 : 404,
			"Pending history already approved",
			"id"
		);
	if (isTransfer && first?.includes("reject"))
		throw new ServiceError(400, "Pending history already rejected", "id");

	const senderShort = async () => {
		const wallet = await walletRepository.findByUser(held.user);
		const sender = await userRepository.findById(held.user);
		return new ServiceError(
			400,
			`${sender?.lastName} ${
				sender?.firstName
			} has insuffient wallet balance to proceed with the approval, wallet balance: NGN ${numberWithCommas(
				Number(wallet?.available).toFixed(2)
			)} at the moment`,
			"available"
		);
	};
	const amount = Number(held?.amount);
	if (isTransfer) {
		const wallet = await walletRepository.findByUser(held.user);
		if (!(Number(wallet?.available) > amount)) throw await senderShort();
	}

	const action = decline ? "declined" : "approved";
	await inTransaction(async () => {
		const claimed = await pendingHistoryRepository.decide(id, action);
		if (!claimed) throw already("approved"); // someone decided between the check and now

		if (!isTransfer) await walletRepository.credit(held.user, "live", amount);
		else if (!decline) {
			const sender = await walletRepository.debit(held.user, "live", amount);
			if (!sender) throw await senderShort(); // spent meanwhile: the decision is not kept either
			for (const history of histories)
				if (history?.user?.toString() !== held?.user?.toString())
					await walletRepository.credit(history.user, "live", amount);
		}
		for (const history of histories)
			await walletHistoryRepository.update(history._id, {
				status: true,
				statusText: decline ? "rejected" : "funded",
			});
	});
	return { held, detailed: await pendingHistoryRepository.findDetailed(id) };
}

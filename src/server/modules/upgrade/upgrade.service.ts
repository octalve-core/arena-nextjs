import { numberWithCommas } from "../../lib/api-helpers";
import { ServiceError } from "../../lib/service-error";
import { inTransaction } from "../../lib/transaction";
import type { ActorContext } from "../../services/context";
import { becomeAgentRepository } from "../../repositories/become-agent.repository";
import { configRepository } from "../../repositories/config.repository";
import { notificationRepository } from "../../repositories/notification.repository";
import { userRepository } from "../../repositories/user.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import {
	balanceOf,
	walletRepository,
} from "../../repositories/wallet.repository";
import { historySerial } from "../wallet/wallet.service";

// The agent's answer to a customer's request to become a reseller or top user (ADR 0006). Approving charges the
// upgrade fee, so it is a claim: the request is answered first (only while it is still unanswered), the fee is
// taken in one guarded update, and all of it is one unit of work (ADR 0014): a failure keeps nothing (ISS-0025).

const FEE_FIELD: Record<string, "resellerUpgradeFee" | "topuserUpgradeFee"> = {
	reseller: "resellerUpgradeFee",
	topuser: "topuserUpgradeFee",
};

const alreadyAnswered = () =>
	new ServiceError(404, "Request data already responded to", "id");

const tooLittle = (available: number, fee: number) =>
	new ServiceError(
		400,
		`User currently do not have sufficient wallet fund to proceed. Wallet: NGN ${numberWithCommas(
			available.toFixed(2)
		)}; Fee: NGN ${numberWithCommas(fee.toFixed(2))}`,
		"wallet"
	);

/** Tells the customer what the agent decided. Never undoes or fails the decision. */
async function tell(ctx: ActorContext, recipient: unknown, message: string) {
	try {
		await notificationRepository.create({
			user: ctx.user._id,
			recipients: [recipient],
			message,
			priority: true,
			fromAdmin: true, // the agent's decision
		});
	} catch (error) {
		console.log({ error: error.message });
	}
}

/** Approves a request: takes the upgrade fee from the customer's wallet and makes them the requested privilege. */
export async function approveUpgrade(ctx: ActorContext, requestId: string) {
	const request = await becomeAgentRepository.findById(requestId);
	if (!request) throw new ServiceError(404, "Request data not found", "id");
	if (request.status) throw alreadyAnswered();

	const { privilege, user } = request;
	const field = FEE_FIELD[privilege];
	const fee = field ? Number((await configRepository.useCase())?.[field]) : 0;
	if (!Number.isFinite(fee) || fee < 0)
		throw new ServiceError(
			400,
			`The ${privilege} upgrade fee is not set, set it in the use case settings first`,
			"usecase"
		);

	const wallet = await walletRepository.findByUser(user);
	if (!wallet) throw new ServiceError(404, "User wallet not found", "wallet");
	if (fee > balanceOf(wallet, "live", "available"))
		throw tooLittle(balanceOf(wallet, "live", "available"), fee);

	let item_id: string;
	try {
		item_id = await historySerial(user, "available");
	} catch (error) {
		throw new ServiceError(400, error.message, "model");
	}

	// One unit of work (ADR 0014): answering the request, taking the fee, its history and the new privilege are kept
	// together or not at all. A wallet that cannot pay aborts it, so the request stays unanswered.
	await inTransaction(async () => {
		if (!(await becomeAgentRepository.respond(request._id, "approved")))
			throw alreadyAnswered();
		let after = wallet;
		if (fee > 0) {
			after = await walletRepository.debit(user, "live", fee);
			if (!after) throw tooLittle(balanceOf(wallet, "live", "available"), fee);
		}
		await walletHistoryRepository.create({
			transaction: request._id,
			user,
			prevBalance: balanceOf(after, "live", "available") + fee,
			balance: balanceOf(after, "live", "available"),
			usage: "upgrade",
			description: `Upgrade to ${privilege} fee`,
			amount: fee,
			item_id,
			transPath: "BecomeAgent",
		});
		await userRepository.setPrivilege(user, privilege);
	});

	await tell(ctx, user, `Your request to be a ${privilege} has been approved`);
	return {
		privilege,
		request: await becomeAgentRepository.findDetailed(request._id),
	};
}

/** Declines a request. Answered only while still unanswered, so it can never overwrite an approval that took the fee. */
export async function declineUpgrade(
	ctx: ActorContext,
	requestId: string,
	reason?: string
) {
	const request = await becomeAgentRepository.findById(requestId);
	if (!request) throw new ServiceError(404, "Data not found", "id");
	if (request.status) throw alreadyAnswered();
	if (!(await becomeAgentRepository.respond(request._id, "declined", reason)))
		throw alreadyAnswered();

	await tell(
		ctx,
		request.user,
		`Your request to be a ${request.privilege} has been declined.\n Reason: ${reason}`
	);
	return {
		privilege: request.privilege,
		request: await becomeAgentRepository.findDetailed(request._id),
	};
}

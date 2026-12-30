import { isFundingProvider } from "../../lib/funding-providers";
import { log } from "../../lib/logger";
import type { ApiRequest, ApiResponse } from "../../http/types";
import {
	debitUserWallet,
	giveBonus as giveBonusToUsers,
	moveToAvailable,
	resolvePending,
	topUpWallet,
	transferFunds,
	openWallet,
} from "./wallet.service";
import { walletRepository } from "../../repositories/wallet.repository";
import { transactionRepository } from "../../repositories/transaction.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import { pendingHistoryRepository } from "../../repositories/pending-history.repository";
import { cardRepository } from "../../repositories/card.repository";
import { bonusRepository } from "../../repositories/bonus.repository";
import { userRepository } from "../../repositories/user.repository";
import { configRepository } from "../../repositories/config.repository";
import { notificationRepository } from "../../repositories/notification.repository";
import {
	existingFunding,
	notifyFunding,
	recordFunding,
	settleFunding,
} from "./funding.service";
import { serialPrefix } from "../../lib/brand";
import { recordAction } from "../../services/activity-log";
import { requireService } from "../../services/purchase.service";
import { purchaseContextOf } from "../../lib/request-context";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import axios from "axios";
import { validationResult } from "express-validator";
import moment from "moment";
import { isValidObjectId } from "../../middleware/auth";
import {
	APIfeatures,
	ErrorResponse,
	numberWithCommas,
	pagination,
} from "../../lib/api-helpers";
import sha512 from "js-sha512";
import Flutterwave from "flutterwave-node-v3";
import { referralSystem } from "../electricity/electricity.controller";
import bcrypt from "bcryptjs";
import { checkWalletPin } from "../../lib/wallet-pin";
import {
	CURRENCY,
	PAYSTACK_REFERENCE,
	flutterwavePayer,
	markOverLimit,
	monnifyReceived,
	overCardLimit,
	paystackNet,
	paystackOverCardLimit,
	samePerson,
} from "../../lib/payment-checks";
import { hmacSha512, rawBodyOf, signatureValid } from "../../lib/webhook";
import { paystackBaseUrl } from "../../lib/paystack";

import { fieldsOf } from "../../repositories/plain";
/** A referral bonus on a funding never undoes or fails the funding: it is paid after the funding is kept. */
const payReferralAfterFunding = async (
	req: ApiRequest,
	res: ApiResponse,
	usecase: unknown,
	amount: number | string,
	provider: string,
	/** whose wallet was funded: a webhook has nobody signed in to take it from */
	funded?: unknown
) => {
	try {
		const paidBy = funded
			? { ...req, user: await userRepository.findById(funded) }
			: req;
		await referralSystem(paidBy, res, usecase, amount, provider, "wallet");
	} catch (error) {
		console.log({ referral: error?.message, provider });
	}
};

const HELD_OVER_LIMIT =
	"Your payment was received. It is above the card funding limit, so your wallet will be credited once it has been approved";

/** The agent has to learn that a payment is waiting, and the person that theirs is. Best effort. */
const notifyHeldFunding = async (
	userId: unknown,
	title: string,
	amount: number
) => {
	try {
		const agent = await userRepository.findAgent();
		const payer = await userRepository.findById(userId);
		await notifyFunding({
			user: userId,
			title,
			recipients: [agent?._id, userId].filter(Boolean),
			message: `NGN ${numberWithCommas(amount)} from ${payer?.firstName} ${payer?.lastName} is waiting for approval: the card payment is above the card funding limit`,
		});
	} catch (error) {
		console.log({ notice: error?.message });
	}
};

const fundingNeedsReference = (res: ApiResponse) =>
	ErrorResponse(res, 400, "The payment reference is missing", "reference");

const notTheirPayment = (res: ApiResponse) =>
	ErrorResponse(
		res,
		400,
		"This payment cannot be credited to your account. If money left your account, please contact support",
		"payment"
	);

export const WebhookLinkCebiz = async (req: ApiRequest, res: ApiResponse) => {
	try {
		// This endpoint used to accept ANY request: anyone who guessed a wallet id could credit it (ISS-0024).
		// Fail closed until a secret is configured; the signature is HMAC-SHA512 of the raw body.
		const cebizSecret = process.env?.CEBIZ_WEBHOOK_SECRET;
		if (!cebizSecret)
			return ErrorResponse(
				res,
				503,
				"The Cebiz webhook is not configured (CEBIZ_WEBHOOK_SECRET)",
				"webhook"
			);
		if (
			!signatureValid(
				hmacSha512(cebizSecret, rawBodyOf(req)),
				req.headers["x-cebiz-signature"]
			)
		)
			return ErrorResponse(res, 400, "Invalid signature");

		let { eventType, data, customer } = req?.body;

		// which payment, never who: a webhook's body names the customer (ISS-0072)
		log("info", "payment.webhook", {
			provider: "cebiz",
			type: eventType,
			reference: data?.reference,
		});
		if (
			eventType?.split(".")[0] === "transaction" &&
			eventType?.split(".")[1] === "successful"
		) {
			const usecase = await configRepository.useCases();
			const autoFund = usecase?.[0]?.autoFund === "enable";
			const walletId = await walletRepository.findByWalletId(
				customer?.wallet_id
			);
			const findPender = await pendingHistoryRepository.findByNestedReference(
				data?.reference
			);

			if (!findPender && walletId) {
				if (!data?.reference) return fundingNeedsReference(res);
				const funded = await recordFunding({
					provider: "cebiz",
					reference: String(data.reference),
					userId: walletId.user,
					amount: Number(data?.amount),
					credit: autoFund,
					history: {
						description: "User funded wallet through virtual account(Cebiz)",
						data: { data, customer },
						status: autoFund,
						statusText: autoFund ? "funded" : "pending",
					},
					pending: {
						data: { data, customer },
						statusText: eventType?.split(".")[1],
						status: true,
						type: "virtual",
						action: autoFund ? "approved" : "pending",
						provider: "cebiz",
					},
				});
				if (!funded.duplicate)
					await notifyFunding({
						user: walletId.user,
						title: "Cebiz",
						message: `Wallet funding ${data?.cahnnel} of NGN ${numberWithCommas(
							data?.amount
						)} ${eventType?.split(".")[1]}`,
					});
			}
		}

		res.json({ msg: "Viola" });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const WebhookLinkPaystack = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		const paystackKey = process.env?.PAYSTACK_KEY;
		let hash = paystackKey ? hmacSha512(paystackKey, rawBodyOf(req)) : "";
		let { event, data } = req?.body;
		log("info", "payment.webhook", {
			provider: "paystack",
			type: event,
			reference: data?.reference,
			outcome: data?.status,
		});

		if (!signatureValid(hash, req.headers["x-paystack-signature"])) {
			return ErrorResponse(res, 400, "Invalid signature");
		}
		let eventSplit = event?.split(".");

		if (eventSplit?.[0] === "customeridentification") {
			let user = await userRepository.findByEmail(data?.email),
				wallet = await walletRepository.findByUser(user?._id);

			await walletRepository.setCustomerIdentification(
				wallet?._id,
				eventSplit?.[1] === "failed"
					? { ...data, reason: req?.body?.reason }
					: data
			);
			if (eventSplit?.[1] === "failed") {
				let findAgent = await userRepository.findAgent();
				await notificationRepository.create({
					user: user?._id,
					title: "Paystack",
					recipients: [findAgent?._id, user?._id],
					message: `Customer identification failed: ${req?.body?.reason}`,
				});
			}
		}

		if (eventSplit?.[0] === "charge") {
			// Idempotency key: the TRANSACTION reference, in both shapes a pending record can have (the webhook
			// stores the event data, `data.reference`; the client-verify path stores Paystack's response,
			// `data.data.reference`). Guarded: an undefined value would match any record without a reference.
			const reference =
				typeof data?.reference === "string" ? data.reference : "";
			let findPender = reference
				? await pendingHistoryRepository.findByEitherReference(reference)
				: null;
			if (findPender) {
				if (findPender?.statusText?.toLowerCase() !== "success") {
					const settled = await settleFunding({
						pendingId: findPender._id,
						outcome: eventSplit?.[1],
						update: {
							status:
								eventSplit?.[1]?.toLowerCase() === "success" ? true : false,
							statusText: eventSplit?.[1],
							data: req?.body?.reason
								? { ...data, reason: req?.body?.reason }
								: data,
						},
						userId: findPender.user,
						amount: Number(findPender?.amount),
						history: {
							description: `User funded wallet: ${data?.gateway_response} through card payment`,
							data,
						},
					});
					if (settled)
						await notifyFunding({
							user: findPender?.user,
							title: "Paystack",
							message: `Transaction wallet funding of NGN ${numberWithCommas(
								findPender?.amount
							)} ${eventSplit?.[1]}: ${data?.gateway_response}`,
						});
				}
			}
			if (!findPender) {
				let userFind = await userRepository.findByEmail(data?.customer?.email);
				let duplicate = false,
					held = false,
					amount = Number(data?.amount / 100);
				if (eventSplit?.[1] === "success") {
					if (!reference) return fundingNeedsReference(res);
					// another currency's figures are not naira; answered 200 so that it is not sent again
					if (data?.currency !== CURRENCY) return res.json({ msg: "Viola" });
					// the app's rules exactly, so that it does not matter which of the two records the payment first
					const usecase = await configRepository.useCases();
					held = paystackOverCardLimit(data, usecase?.[0]);
					const credit = usecase?.[0]?.autoFund === "enable" && !held;
					const kept = markOverLimit(data, held);
					amount = paystackNet(data);
					const funded = await recordFunding({
						provider: "paystack",
						reference,
						userId: userFind?._id,
						amount,
						credit,
						history: {
							description: "User funded wallet through card payment",
							data: kept,
							status: credit,
							statusText: credit ? "funded" : "pending",
						},
						pending: {
							data: kept,
							statusText: data?.status,
							status: true,
							type: data?.channel === "dedicated_nuban" ? "virtual" : "card",
							action: credit ? "approved" : "pending",
							provider: "paystack",
						},
					});
					duplicate = funded.duplicate;
					if (!duplicate && held)
						await notifyHeldFunding(userFind?._id, "Paystack", amount);
					if (!duplicate && !held)
						await payReferralAfterFunding(
							req,
							res,
							usecase,
							amount,
							"paystack",
							userFind?._id
						);
				}
				if (!duplicate && !held)
					await notifyFunding({
						user: userFind?._id,
						title: "Paystack",
						message: `Wallet funding of NGN ${numberWithCommas(
							amount
						)} ${eventSplit?.[1]}: ${data?.reason}`,
					});
			}
		}

		if (eventSplit?.[0] === "transfer") {
			const transferCode =
				typeof data?.transfer_code === "string" ? data.transfer_code : "";
			let findPender = transferCode
				? await pendingHistoryRepository.findByTransferCode(transferCode)
				: null;

			if (findPender?.statusText?.toLowerCase() !== "success") {
				await pendingHistoryRepository.update(findPender?._id, {
					status: eventSplit?.[1]?.toLowerCase() === "success" ? true : false,
					statusText: eventSplit?.[1],
					data: req?.body?.reason
						? { ...data, reason: req?.body?.reason }
						: data,
				});
			}

			await notificationRepository.create({
				user: findPender?.user,
				title: "Paystack",
				recipients: [findPender?.user],
				message: `Withdrawal of NGN ${numberWithCommas(findPender?.amount)} ${
					eventSplit?.[1]
				}: ${data?.reason}`,
			});
		}

		res.json({ msg: "Viola" });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

const computeHash = requestBody => {
	const result = sha512.sha512.hmac(
		process.env?.MONNIFY_SECRET_KEY,
		requestBody
	);
	return result;
};

export const WebhookMonnify = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let hash = process.env?.MONNIFY_SECRET_KEY
			? computeHash(rawBodyOf(req))
			: "";

		if (!signatureValid(hash, req.headers["monnify-signature"])) {
			return ErrorResponse(res, 400, "Invalid signature");
		}
		let { eventData, eventType } = req?.body;
		log("info", "payment.webhook", {
			provider: "monnify",
			type: eventType,
			reference: eventData?.transactionReference,
			outcome: eventData?.paymentStatus,
		});
		// answered 200 all the same, so that it is not sent again
		if (!monnifyReceived(eventType, eventData))
			return res.json({ msg: "Viola" });

		const usecase = await configRepository.useCases();
		const autoFund = usecase?.[0]?.autoFund === "enable";
		let walletId;

		const reserved =
			eventData?.product?.type?.toUpperCase() === "RESERVED_ACCOUNT";
		if (reserved) {
			walletId = await walletRepository.findByWalletId(
				eventData?.product?.reference
			);
		} else {
			let userId = await userRepository.findByEmail(eventData?.customer?.email);
			if (userId) {
				walletId = await walletRepository.findByUser(userId?._id);
			}
		}

		let findPender = await pendingHistoryRepository.findByMonnifyReference(
			eventData?.transactionReference
		);

		if (!findPender && walletId) {
			if (!eventData?.transactionReference) return fundingNeedsReference(res);
			const amount = Number(eventData?.settlementAmount);
			// a reserved account is a bank transfer: the card limit is for what came through the checkout
			const held =
				!reserved &&
				overCardLimit(
					Math.max(Number(eventData?.amountPaid) || 0, amount),
					usecase?.[0]
				);
			const credit = autoFund && !held;
			const kept = markOverLimit(eventData, held);
			const method = eventData?.paymentMethod?.trim()?.toLowerCase();
			const funded = await recordFunding({
				provider: "monnify",
				reference: String(eventData.transactionReference),
				userId: walletId.user,
				amount,
				credit,
				history: {
					description: `User funded wallet through ${reserved ? "virtual account" : method}`,
					data: kept,
					status: credit,
					statusText: credit ? "funded" : "pending",
				},
				// a payment started from the app carries the serial number the app made up
				itemId: generated =>
					!reserved && eventData?.product?.reference?.includes("WH|W")
						? eventData?.product?.reference
						: generated,
				pending: {
					data: kept,
					statusText: eventType,
					status: true,
					// what waits from the checkout is listed with the card payments, however it was paid
					type: reserved ? "virtual" : credit ? method : "card",
					action: credit ? "approved" : "pending",
					provider: "monnify",
				},
			});
			if (!funded.duplicate && held)
				await notifyHeldFunding(walletId.user, "Monnify", amount);
			if (!funded.duplicate && !held) {
				await payReferralAfterFunding(
					req,
					res,
					usecase,
					eventData?.settlementAmount,
					"monnify",
					walletId.user
				);
				await notifyFunding({
					user: walletId.user,
					title: "Monnify",
					message: `Wallet funding ${
						eventData?.paymentMethod
					} of NGN ${numberWithCommas(
						eventData?.settlementAmount
					)} ${eventType}: ${eventData?.paymentDescription}`,
				});
			}
		}
		res.json({ msg: "Viola" });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const WebhookFlutterwave = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let hash = process.env.FLUTTERWAVE_HASH_KEY;
		let { data, event } = req?.body;
		log("info", "payment.webhook", {
			provider: "flutterwave",
			type: event,
			reference: data?.tx_ref,
			outcome: data?.status,
		});

		if (!signatureValid(hash, req.headers["verif-hash"])) {
			return ErrorResponse(res, 400, "Invalid signature");
		}

		const usecase = await configRepository.useCases();
		const autoFund = usecase?.[0]?.autoFund === "enable";

		let findPender = await pendingHistoryRepository.findByFlutterwaveRef(
			data?.flw_ref
		);

		if (!findPender && data?.status?.includes("success")) {
			if (!data?.flw_ref) return fundingNeedsReference(res);
			const flw = new Flutterwave(
				process.env.FLUTTERWAVE_PUBLIC_KEY,
				process.env.FLUTTERWAVE_SECRET_KEY
			);

			let verified: any;
			try {
				const transactionId = data?.id;
				verified = await flw.Transaction.verify({
					id: transactionId?.toString(),
				});
			} catch (error) {
				console.log({ error: error.response?.data });
				return ErrorResponse(
					res,
					400,
					error?.response?.data?.message
						? error?.response?.data?.message
						: error?.message
				);
			}

			// The hash is a fixed shared string, not a signature over the body: which payment, how much, in what
			// money and who paid all come from Flutterwave's own answer.
			const payment = verified?.data;
			const confirmed =
				payment?.status === "successful" &&
				payment?.currency === CURRENCY &&
				String(payment?.flw_ref) === String(data.flw_ref);
			const userFind = confirmed
				? await userRepository.findByEmail(
						flutterwavePayer(payment?.customer?.email)
					)
				: null;
			const walletId = userFind
				? await walletRepository.findByUser(userFind._id)
				: null;

			if (walletId) {
				const factorAmount = Number(payment?.amount) - Number(payment?.app_fee);
				const held = overCardLimit(payment?.amount, usecase?.[0]);
				const credit = autoFund && !held;
				const kept = markOverLimit(payment, held);
				const funded = await recordFunding({
					provider: "flutterwave",
					reference: String(payment.flw_ref),
					userId: walletId.user,
					amount: factorAmount,
					credit,
					history: {
						description: `User funded wallet through ${payment?.payment_type}, (flutterwave)`,
						data: kept,
						status: credit,
						statusText: credit ? "funded" : "pending",
					},
					pending: {
						data: kept,
						statusText: payment?.status,
						status: true,
						type: credit ? payment?.payment_type : "card",
						action: credit ? "approved" : "pending",
						provider: "flutterwave",
					},
				});
				if (!funded.duplicate && held)
					await notifyHeldFunding(walletId.user, "Flutterwave", factorAmount);
				if (!funded.duplicate && !held) {
					await payReferralAfterFunding(
						req,
						res,
						usecase,
						factorAmount,
						"flutterwave",
						walletId.user
					);
					await notifyFunding({
						user: walletId.user,
						title: "Flutterwave",
						message: `Wallet funding ${
							payment?.payment_type
						} of NGN ${numberWithCommas(factorAmount)} ${payment?.status}: ${
							payment?.narration
						}`,
					});
				}
			}
		}
		res.json({ msg: "Viola" });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletHistory = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { type, user, search } = req?.query;

		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 500,
		};

		let typeArr = ["all", "commission", "bonus", "wallet", "referral"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 404, "Wallet type not found");

		// ISS-0052: `user` (whose history) is for agents. Anyone else may name only themselves; somebody else's
		// history is refused, not answered.
		if (
			user &&
			req?.user?.privilege !== "agent" &&
			String(user) !== String(req?.user?._id)
		)
			return ErrorResponse(
				res,
				403,
				"Only an agent can list another person's wallet history",
				"user"
			);

		// who and what the list is about: everyone's for an agent asking for "all", otherwise the person's own,
		// or the person asked about (never mixed with a title when one is asked about)
		let userId: unknown, title: string | undefined;
		if (type === "all") {
			if (req?.user?.privilege !== "agent") {
				userId = req?.user?._id;
				req.query = {
					...req?.query,
					limit: req?.query?.limit ? req?.query?.limit : 200,
				};
			} else {
				req.query = {
					...req?.query,
					limit: req?.query?.limit ? req?.query?.limit : 500,
				};
			}
		} else {
			userId = req?.user?._id;
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 100,
			};
			if (!user) {
				title = type;
			} else {
				let checkId = isValidObjectId(user);

				if (!checkId) return ErrorResponse(res, 404, "User not found", "user");
				let checkUser = await userRepository.findById(user);
				if (!checkUser)
					return ErrorResponse(res, 404, "User not found", "user", [
						{
							msg: "Type not valid",
							param: "type",
							suggestions: typeArr,
						},
					]);
				userId = user;
			}
		}

		const { data, total } = await walletHistoryRepository.pageOfHistory(
			{ domain: req?.userDomain, userId, title, search },
			req?.query
		);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: `${type} wallet successfully retrieved`,
			data,
			paginate,
			search,
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getManualApproval = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { type, search } = req?.query;

		if (req?.user?.privilege !== "agent") {
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 200,
			};
		}
		if (req?.user?.privilege === "agent") {
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 500,
			};
		}

		let typeArr = ["virtual", "card", "transfer"];

		if (!typeArr?.includes(type))
			return ErrorResponse(
				res,
				404,
				"Wallet fund type type not valid",
				"type",
				[
					{
						msg: "Wallet funding type not valid",
						param: "type",
						suggestions: typeArr,
					},
				]
			);

		const { data, total } = await pendingHistoryRepository.pageAwaitingApproval(
			{ domain: req?.userDomain, type, search },
			req?.query
		);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: `${type} wallet funding successfully retrieved`,
			data,
			paginate,
			search,
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updateManualApproval = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { id } = req?.params,
			{ decline } = req?.query;
		if (!isValidObjectId(id))
			return ErrorResponse(res, 400, "Invalid update id", "id");
		const { held, detailed } = await resolvePending(id, !!decline);
		await recordAction(req, {
			message: `${decline ? "declined" : "approved"} pending ${held?.type} funding of ${held?.amount}`,
			reference: id,
			IdPath: "PendingHistory",
		});
		// the bonus on a payment held for being over the card limit waits for the approval, and is paid with it
		if (held?.data?.heldOverLimit)
			await payReferralAfterFunding(
				req,
				res,
				await configRepository.useCases(),
				Number(held.amount),
				held.provider,
				held.user
			);
		res.json({
			msg: `Pending ${held?.type} ${held?.provider} history updated successfully`,
			data: detailed,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const fundWallet = async (req: ApiRequest, res: ApiResponse) => {
	try {
		var usecase = await configRepository.useCases();

		var billerKey = process.env?.PAYSTACK_KEY;

		if (usecase?.[0]?.fundWallet !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWallet"
			);

		if (usecase?.[0]?.fundWalletPaystack !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWalletPaystack"
			);

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		if (!billerKey)
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"paystack"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { reference } = req.body;
		if (typeof reference !== "string" || !PAYSTACK_REFERENCE.test(reference))
			return ErrorResponse(res, 400, "Invalid payment reference", "reference");
		let dataRes: any = {};

		try {
			var res1 = await axios.get(
				`/transaction/verify/${encodeURIComponent(reference)}`,
				{
					baseURL: paystackBaseUrl(),
					headers: { Authorization: `Bearer ${billerKey}` },
				}
			);
			// console.log({ res1: res1?.data });
			dataRes = res1?.data?.data;
		} catch (error) {
			console.log({ error: error.response?.data });
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.message
					? error?.response?.data?.message
					: error?.message,
				"paystack"
			);
		}
		if (!res1?.data?.status)
			return ErrorResponse(res, 400, "Transaction not found");

		if (res1?.data?.data?.status !== "success")
			return ErrorResponse(
				res,
				400,
				res1?.data?.data?.gateway_response,
				"payment"
			);

		if (
			dataRes?.reference !== reference ||
			dataRes?.currency !== CURRENCY ||
			!samePerson(dataRes?.customer?.email, req?.user?.email)
		)
			return notTheirPayment(res);

		// The payment is verified as successful. Credit it ONCE per Paystack reference (ISS-0041): asking again
		// with the same reference, or the webhook arriving for it, never credits a second time.
		const autoFund = usecase?.[0]?.autoFund === "enable";
		const net = paystackNet(dataRes);
		// over the card limit it is recorded all the same, but nothing moves until the agent approves it
		const held = paystackOverCardLimit(dataRes, usecase?.[0]);
		const credit = autoFund && !held;
		const kept = markOverLimit(dataRes, held);
		const paymentReference = reference;
		const checkRef = serialPrefix("WH|W").split("|").join("");
		const refDate = reference?.split(checkRef)?.[1];
		const refDate3 = refDate?.slice(
			0,
			refDate?.indexOf(moment()?.format("YYYY"))
		);
		const refDate4 = refDate?.slice(refDate?.indexOf(moment()?.format("YYYY")));
		const funded = await recordFunding({
			provider: "paystack",
			reference: paymentReference,
			userId: req?.user?._id,
			amount: net,
			credit,
			history: {
				deviceProperties: req?.deviceInfo,
				description: "User funded wallet through card payment(paystack)",
				data: kept,
				status: credit,
				statusText: credit ? "funded" : "pending",
			},
			// a payment started from the app carries the serial number the app made up
			itemId: generated =>
				reference?.includes(checkRef)
					? `${serialPrefix("WH|W")}|${refDate3}|${refDate4}`
					: generated,
			pending: {
				data: kept,
				statusText: dataRes?.status,
				type: "card",
				action: credit ? "approved" : "pending",
				provider: "paystack",
			},
		});
		const history = funded.duplicate
			? ((await existingFunding("paystack", paymentReference))?.history ?? null)
			: funded.history;
		if (!funded.duplicate && held)
			await notifyHeldFunding(req?.user?._id, "Paystack", net);
		if (!funded.duplicate && !held)
			await payReferralAfterFunding(req, res, usecase, net, "paystack");

		res.json({
			msg: held
				? HELD_OVER_LIMIT
				: `Your wallet funding ${
						dataRes?.gateway_response
							? dataRes?.gateway_response
							: dataRes?.status
					}`,
			data: history ? history : dataRes,
			status: dataRes?.gateway_response
				? dataRes?.gateway_response
				: dataRes?.status,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updateWalletFunding = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		var usecase = await configRepository.useCases();

		if (usecase?.[0]?.fundWallet !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWallet"
			);

		if (usecase?.[0]?.fundWalletPaystack !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWalletPaystack"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		if (!process.env?.PAYSTACK_KEY)
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"paystack"
			);

		let { reference, pin, otp, phone, birthday, status } = req.body;

		let typeArr = ["send_birthday", "send_phone", "send_otp", "send_pin"];

		if (!typeArr?.includes(status))
			return ErrorResponse(res, 400, null, null, [
				{
					msg: "Validation status not valid",
					param: "status",
					suggestions: typeArr,
				},
			]);

		let data: any = { reference },
			typeParam = "submit_birthday";

		if (status === typeArr[0]) {
			data = { ...data, birthday: moment(birthday).add(1, "h").toISOString() };
			typeParam = "submit_birthday";
		} else if (status === typeArr[1]) {
			data = { ...data, phone };
			typeParam = "submit_phone";
		} else if (status === typeArr[2]) {
			data = { ...data, otp };
			typeParam = "submit_otp";
		} else if (status === typeArr[3]) {
			data = { ...data, pin };
			typeParam = "submit_pin";
		}
		let dataRes;
		try {
			var res3 = await axios.post(
				`/charge/${typeParam}`,
				{ ...data },
				{
					baseURL: paystackBaseUrl(),
					headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
				}
			);
			dataRes = { ...res3?.data?.data };
		} catch (error) {
			console.log({ error: error.response?.data }, "two");
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.data?.message
					? error?.response?.data?.data?.message
					: error?.response?.data?.message
						? error?.response?.data?.message
						: error?.message
			);
		}

		let history: any = null;
		let newlyFunded = false;
		let held = false;
		if (dataRes?.status === "success") {
			// credited ONCE per Paystack reference, however often this is asked (ISS-0041)
			held = paystackOverCardLimit(dataRes, usecase?.[0]);
			const credit = usecase?.[0]?.autoFund === "enable" && !held;
			const kept = markOverLimit(dataRes, held);
			const paymentReference = String(dataRes?.reference || reference);
			const funded = await recordFunding({
				provider: "paystack",
				reference: paymentReference,
				userId: req?.user?._id,
				amount: paystackNet(dataRes),
				credit,
				history: {
					deviceProperties: req?.deviceInfo,
					description: "User funded wallet through card payment(paystack)",
					data: kept,
					status: credit,
					statusText: credit ? "funded" : "pending",
				},
				pending: {
					data: kept,
					statusText: dataRes?.status,
					type: "card",
					action: credit ? "approved" : "pending",
					provider: "paystack",
				},
			});
			newlyFunded = !funded.duplicate;
			history = funded.duplicate
				? ((await existingFunding("paystack", paymentReference))?.history ??
					null)
				: funded.history;
		} else {
			// still waiting for the customer (PIN, OTP ...): keep the record of the payment up to date
			await pendingHistoryRepository.updateOpenCardPayment(
				reference,
				req?.user?._id,
				{
					data: dataRes,
					statusText: dataRes?.status,
					type: "card",
					action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
					provider: "paystack",
				}
			);
		}
		if (newlyFunded && held)
			await notifyHeldFunding(req?.user?._id, "Paystack", paystackNet(dataRes));
		if (newlyFunded && !held)
			await payReferralAfterFunding(
				req,
				res,
				usecase,
				paystackNet(dataRes),
				"paystack"
			);
		res.json({
			msg: held
				? HELD_OVER_LIMIT
				: `Your wallet funding ${
						dataRes?.gateway_response
							? dataRes?.gateway_response
							: dataRes?.status
					}`,
			data: history ? history : dataRes,
			status: dataRes?.gateway_response
				? dataRes?.gateway_response
				: dataRes?.status,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const giveBonus = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { amount, user, description, title, category } = req?.body;
		const bonus = await giveBonusToUsers(
			purchaseContextOf(req),
			{ amount, user, description, title, category },
			id => !!isValidObjectId(id)
		);
		res.json({
			msg: `NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} bonus given successfully`,
			data: bonus,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const moveBonus = async (req: ApiRequest, res: ApiResponse) => {
	try {
		await moveToAvailable(purchaseContextOf(req), "bonus");
		res.json({ msg: "Bonus moved successfully" });
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const moveReferral = async (req: ApiRequest, res: ApiResponse) => {
	try {
		await moveToAvailable(purchaseContextOf(req), "referral");
		res.json({ msg: "Referral moved successfully" });
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const moveCommission = async (req: ApiRequest, res: ApiResponse) => {
	try {
		await moveToAvailable(purchaseContextOf(req), "commission");
		res.json({ msg: "Commission moved successfully" });
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const addWallet = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { history, person, amount } = await topUpWallet(
			purchaseContextOf(req),
			req?.body
		);
		res.json({
			msg: `${person?.lastName} ${
				person?.firstName
			} wallet funded with NGN ${numberWithCommas(Number(amount).toFixed(2))}`,
			data: history,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const transferFund = async (req: ApiRequest, res: ApiResponse) => {
	try {
		const usecase = await requireService("transferFund");
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { history, recipient, amount, funded } = await transferFunds(
			purchaseContextOf(req),
			req?.body,
			usecase
		);
		res.json({
			msg: `${recipient?.lastName} ${recipient?.firstName} wallet ${
				funded ? "funded" : "pending"
			} with NGN ${numberWithCommas(Number(amount).toFixed(2))}`,
			data: history,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletBalance = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let wallet = await walletRepository.findByUser(req?.user?._id);

		res.json({
			msg: "Wallet details successfully retrieved",
			data:
				req?.userAuth === "api"
					? {
							available:
								req?.userDomain === "test"
									? wallet?.test_available
									: wallet?.available,
							commission:
								req?.userDomain === "test"
									? wallet?.test_commission
									: wallet?.commission,
							bonus:
								req?.userDomain === "test" ? wallet?.test_bonus : wallet?.bonus,
							referral:
								req?.userDomain === "test"
									? wallet?.test_referral
									: wallet?.referral,
						}
					: {
							...fieldsOf(wallet),
							wallet_pin: wallet?.wallet_pin ? true : false,
						},
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let wallet = await walletRepository.findByUser(req?.user?._id);
		if (req?.userDomain === "live")
			if (process.env?.MONNIFY_SECRET_KEY && !wallet?.monnifyAccount) {
				try {
					var resAuth = await axios.post(
						`/api/v1/auth/login`,
						{},
						{
							baseURL: process?.env?.MONNIFY_API_ENDPOINT,
							auth: {
								username: process?.env?.MONNIFY_API_KEY,
								password: process?.env?.MONNIFY_SECRET_KEY,
							},
						}
					);
				} catch (error) {
					console.log({ error: error.message });
					console.log({ errorAPIMonnify: error.response?.data });
					// return ErrorResponse(
					// 	res,
					// 	400,
					// 	error?.response?.data?.error_description
					// 		? error?.response?.data?.error_description
					// 		: error?.message
					// );
				}
				if (resAuth?.data?.responseBody?.accessToken)
					try {
						var resMon = await axios.get(
							`/api/v2/bank-transfer/reserved-accounts/${wallet?.wallet_id}`,
							{
								baseURL: process?.env?.MONNIFY_API_ENDPOINT,
								headers: {
									Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
								},
							}
						);
						await walletRepository.setMonnifyAccount(
							wallet?._id,
							resMon?.data?.responseBody
						);
					} catch (error) {
						console.log({ error: error.message });
						console.log({ errorAPIMonnify: error.response?.data });
						// return ErrorResponse(
						// 	res,
						// 	400,
						// 	error?.response?.data?.responseMessage
						// 		? error?.response?.data?.responseMessage
						// 		: error?.message
						// );
					}
			}

		// if (process?.env?.PAYSTACK_KEY) {
		// 	try {
		// 		var resPay = await axios.get(`/customer/${req?.user?.email}`, {
		// 			baseURL: "https://api.paystack.co",
		// 			headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
		// 		});
		// 	} catch (error) {
		// 		console.log({ error: error.message });
		// 		console.log({ errorAPIPaystack: error.response?.data });
		// 		return ErrorResponse(
		// 			res,
		// 			400,
		// 			error?.response?.data?.data?.message
		// 				? error?.response?.data?.data?.message
		// 				: error?.response?.data?.message
		// 				? error?.response?.data?.message
		// 				: error?.message
		// 		);
		// 	}
		// }

		if (process.env.CEBIZ_API_KEY && wallet?.external_cebiz) {
			try {
				var resMonCebiz = await axios.post(
					`/api/v1/start`,
					{
						user_wallet: wallet?.external_cebiz,
						service_code: "FETCH_ACCOUNT",
					},
					{
						baseURL: process?.env?.CEBIZ_API_ENPOINT,
						headers: {
							Authorization: process.env?.CEBIZ_API_KEY,
						},
					}
				);
			} catch (error) {
				console.log({ error: error.message });
				console.log({ errorAPICebiz: error.response?.data });
			}
		}

		const {
			purchase,
			commission: commissionTotal,
			wallet: walletTotal,
			bonus: bonusTotal,
		} = await walletHistoryRepository.totalsOfUser(
			req?.user?._id,
			req?.userDomain
		);
		const { dash1, dash2, dash3, dash4, dayCount } =
			await transactionRepository.salesSummary(req?.user, req?.userDomain);

		let main: any = {
			msg: "Wallet details successfully retrieved",
			data: {
				...fieldsOf(wallet),
				// virtual: process.env?.PAYSTACK_KEY
				// ? resPay?.data?.data?.dedicated_account
				// ? resPay?.data?.data?.dedicated_account
				// : null
				// : null,
				virtual: wallet?.monnifyAccount
					? wallet?.monnifyAccount
					: req?.userDomain === "live" && process.env?.MONNIFY_SECRET_KEY
						? resMon?.data?.responseBody
							? resMon?.data?.responseBody
							: null
						: null,
				wallet_pin: wallet?.wallet_pin ? true : false,
				cebiz:
					req?.userDomain === "live" && process?.env?.CEBIZ_API_KEY
						? resMonCebiz?.data?.data
							? resMonCebiz?.data?.data
							: resMonCebiz?.data
						: null,
				purchase,
				commissionTotal,
				walletTotal,
				bonusTotal,
				transactions: {
					day: dash2?.find(
						item =>
							item?._id?.day == moment().dayOfYear() &&
							item?._id?.month == moment().format("M") &&
							item?._id?.year == moment().format("YYYY")
					)?.total,
					month: dash1?.find(
						item =>
							item?._id?.month == moment().format("M") &&
							item?._id?.year == moment().format("YYYY")
					)?.total,
					total: dash1?.reduce?.((a, i) => (a += i?.total), 0),
					dayCount: dayCount,
					agent: ["agent", "superadmin"]?.includes(
						req.user.privilege.toLowerCase()
					)
						? {
								day: dash4?.find(
									item =>
										item?._id?.day == moment().dayOfYear() &&
										item?._id?.month == moment().format("M") &&
										item?._id?.year == moment().format("YYYY")
								)?.total,
								month: dash3?.find(
									item =>
										item?._id?.month == moment().format("M") &&
										item?._id?.year == moment().format("YYYY")
								)?.total,
								total: dash3?.reduce?.((a, i) => (a += i?.total), 0),
							}
						: null,
				},
			},
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletStat = async (req: ApiRequest, res: ApiResponse) => {
	try {
		const { dash1, dash2, dash3, dash4, dayCount } =
			await transactionRepository.salesSummary(req?.user, req?.userDomain);

		let main: any = {
			msg: "Wallet details successfully retrieved",
			data: {
				day: dash2?.find(
					item =>
						item?._id?.day == moment().dayOfYear() &&
						item?._id?.month == moment().format("M") &&
						item?._id?.year == moment().format("YYYY")
				)?.total,
				month: dash1?.find(
					item =>
						item?._id?.month == moment().format("M") &&
						item?._id?.year == moment().format("YYYY")
				)?.total,
				total: dash1?.reduce?.((a, i) => (a += i?.total), 0),
				dayCount: dayCount,
				agent: ["agent", "superadmin"]?.includes(
					req.user.privilege.toLowerCase()
				)
					? {
							day: dash4?.find(
								item =>
									item?._id?.day == moment().dayOfYear() &&
									item?._id?.month == moment().format("M") &&
									item?._id?.year == moment().format("YYYY")
							)?.total,
							month: dash3?.find(
								item =>
									item?._id?.month == moment().format("M") &&
									item?._id?.year == moment().format("YYYY")
							)?.total,
							total: dash3?.reduce?.((a, i) => (a += i?.total), 0),
						}
					: null,
			},
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

// export const fundWalletMonnify = async (req: ApiRequest, res: ApiResponse) => {
// 	try {
// 		let errors = validationResult(req);
// 		if (!errors.isEmpty())
// 			return res.status(400).json({
// 				error: errors.array(),
// 			});

// 		let { payment_data, amount } = req.body,
// 			errArr = [];

// 		try {
// 			var resAuth = await axios.post(
// 				`/api/v1/auth/login`,
// 				{},
// 				{
// 					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
// 					auth: {
// 						username: process?.env?.MONNIFY_API_KEY,
// 						password: process?.env?.MONNIFY_SECRET_KEY,
// 					},
// 				}
// 			);
// 		} catch (error) {
// 			console.log({ error: error.message });
// 			console.log({ errorAPIMonnify: error.response?.data });
// 			return ErrorResponse(
// 				res,
// 				400,
// 				error?.response?.data?.error_description
// 					? error?.response?.data?.error_description
// 					: error?.message
// 			);
// 		}
// 		console.log({ req: req.header, req1: req?.headers });
// 		let dataRes = {},
// 			reference = `REF||${getUniquePasscode(10)}||${amount}`;

// 		try {
// 			let data = {
// 				email: req?.user?.email,
// 				amount,
// 				transactionReference: reference,
// 				collectionChannel: "API_NOTIFICATION",
// 				deviceInformation: {
// 					httpBrowserLanguage: "en-US",
// 					httpBrowserJavaEnabled: false,
// 					httpBrowserJavaScriptEnabled: true,
// 					httpBrowserColorDepth: 24,
// 					httpBrowserScreenHeight: 1203,
// 					httpBrowserScreenWidth: 2138,
// 					httpBrowserTimeDifference: "",
// 					userAgentBrowserValue: req?.header?.("user-agent"),
// 				},
// 			};

// 			if (!payment_data?.card_number)
// 				errArr?.push({ msg: "Card number required", param: "card_number" });
// 			if (!payment_data?.card_cvv)
// 				errArr?.push({ msg: "Card CVV required", param: "card_cvv" });
// 			if (!payment_data?.card_expiry)
// 				errArr?.push({
// 					msg: "Card expiry required",
// 					param: "card_expiry",
// 				});
// 			if (!payment_data?.card_pin)
// 				errArr?.push({
// 					msg: "Card pin required",
// 					param: "card_pin",
// 				});

// 			if (errArr?.length > 0)
// 				return ErrorResponse(res, 400, null, null, errArr);

// 			data = {
// 				...data,
// 				card: {
// 					number: payment_data?.card_number?.split(" ")?.join(""),
// 					cvv: payment_data?.card_cvv,
// 					pin: payment_data?.card_pin,
// 					expiryYear: `${moment()
// 						.format("YYYY")
// 						?.slice(0, 2)}${payment_data?.card_expiry?.split("/")[1]?.trim()}`,
// 					expiryMonth: payment_data?.card_expiry?.split("/")[0]?.trim(),
// 				},
// 			};

// 			var res3 = await axios.post(
// 				`/api/v1/merchant/cards/charge`,
// 				{ ...data },
// 				{
// 					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
// 					headers: {
// 						Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
// 					},
// 				}
// 			);
// 			// console.log({ res3: res3?.data?.data });

// 			dataRes = await { ...res3?.data?.responseBody };
// 		} catch (error) {
// 			console.log({ error: error?.response?.data }, "two");
// 			return ErrorResponse(
// 				res,
// 				400,
// 				error?.response?.data?.responseMessage
// 					? error?.response?.data?.responseMessage
// 					: error?.response?.data?.message
// 					? error?.response?.data?.message
// 					: error?.message
// 			);
// 		}

// 		if (res3?.data?.responseBody?.status?.toLowerCase() === "success") {
// 			let successKey = ["OVERPAID", "PAID"];

// 			try {
// 				var res1 = await axios.get(`/api/v2/transactions/${reference}`, {
// 					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
// 					headers: {
// 						Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
// 					},
// 				});
// 				// console.log({ res1: res1?.data });
// 			} catch (error) {
// 				console.log({ error: error.response?.data });
// 				return ErrorResponse(
// 					res,
// 					400,
// 					error?.response?.data?.message
// 						? error?.response?.data?.message
// 						: error?.message
// 				);
// 			}
// 			if (!successKey?.includes(res1?.data?.responseBody?.paymentStatus))
// 				return ErrorResponse(res, 400, "Transaction not found");

// 			if (successKey?.includes(res1?.data?.responseBody?.paymentStatus)) {
// 				let checkCard = await CardModel.findOne({
// 					card_number: payment_data?.card_number,
// 					user: req?.user?._id,
// 				});

// 				if (!checkCard) {
// 					let newCard = new CardModel({
// 						card_number: payment_data?.card_number,
// 						card_cvv: payment_data?.card_cvv,
// 						card_expiry: payment_data?.card_expiry,
// 						user: req?.user?._id,
// 					});

// 					await newCard?.save();
// 				}

// 				var walletId = await walletRepository.findByUser(req?.user?._id);

// 				var newWallet = new WalletHistory({
// 					user: req?.user?._id,
// 					prevBalance: walletId?.available,
// 					balance: walletId?.available + Number(amount),
// 					type: "credit",
// 					title: "wallet",
// 					usage: "wallet",
// 					description: "User funded wallet",
// 					data: dataRes,
// 					amount,
// 				});
// 				await newWallet?.save();
// 				await WalletModel.findOneAndUpdate(
// 					{ user: req?.user?._id },
// 					{
// 						available: Number(walletId?.available) + Number(amount),
// 					},
// 					{ new: true }
// 				);
// 			}
// 		}

// 		res.json({
// 			msg: `Your wallet funding ${res3?.data?.responseBody?.message}`,
// 			data: newWallet ? newWallet : dataRes,
// 			status: res3?.data?.responseBody?.message,
// 		});
// 	} catch (error) {
// 		if (newWallet) {
// 			await WalletHistory.findByIdAndDelete(newWallet?._id);
// 			await WalletModel.findOneAndUpdate(
// 				{ user: req?.user?._id },
// 				{
// 					available: Number(walletId?.available) - Number(amount),
// 				},
// 				{ new: true }
// 			);
// 		}
// 		console.log(error.message);
// 		return res.status(500).json({
// 			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
// 		});
// 	}
// };

// export const updateWalletFundingMonnify = async (req: ApiRequest, res: ApiResponse) => {
// 	try {
// 		let errors = validationResult(req);
// 		if (!errors.isEmpty())
// 			return res.status(400).json({
// 				error: errors.array(),
// 			});

// 		let { reference, token, tokenId } = req.body;

// 		let data = { transactionReference: reference, tokenId, token };

// 		try {
// 			var resAuth = await axios.post(
// 				`/api/v1/auth/login`,
// 				{},
// 				{
// 					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
// 					auth: {
// 						username: process?.env?.MONNIFY_API_KEY,
// 						password: process?.env?.MONNIFY_SECRET_KEY,
// 					},
// 				}
// 			);
// 		} catch (error) {
// 			console.log({ error: error.message });
// 			console.log({ errorAPIMonnify: error.response?.data });
// 			return ErrorResponse(
// 				res,
// 				400,
// 				error?.response?.data?.error_description
// 					? error?.response?.data?.error_description
// 					: error?.message
// 			);
// 		}

// 		try {
// 			var res3 = await axios.post(
// 				`/api/v1/merchant/cards/otp/authorize`,
// 				{ ...data },
// 				{
// 					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
// 					headers: {
// 						Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
// 					},
// 				}
// 			);
// 		} catch (error) {
// 			console.log({ error: error.response?.data }, "two");
// 			return ErrorResponse(
// 				res,
// 				400,
// 				error?.response?.data?.data?.message
// 					? error?.response?.data?.data?.message
// 					: error?.response?.data?.message
// 					? error?.response?.data?.message
// 					: error?.message
// 			);
// 		}

// 		if (res3?.data?.responseBody?.status?.toLowerCase() === "success") {
// 			let successKey = ["OVERPAID", "PAID"];

// 			try {
// 				var res1 = await axios.get(`/api/v2/transactions/${reference}`, {
// 					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
// 					headers: {
// 						Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
// 					},
// 				});
// 				// console.log({ res1: res1?.data });
// 			} catch (error) {
// 				console.log({ error: error.response?.data });
// 				return ErrorResponse(
// 					res,
// 					400,
// 					error?.response?.data?.message
// 						? error?.response?.data?.message
// 						: error?.message
// 				);
// 			}
// 			if (!successKey?.includes(res1?.data?.responseBody?.paymentStatus))
// 				return ErrorResponse(res, 400, "Transaction not found");
// 		}

// 		res.json({
// 			msg: `Your wallet funding ${res3?.data?.responseBody?.message}`,
// 			data: res3?.data?.responseBody,
// 		});
// 	} catch (error) {
// 		console.log(error.message);
// 		return res.status(500).json({
// 			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
// 		});
// 	}
// };

export const getCardSaved = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let cards = await cardRepository.findByUser(req?.user?._id);

		res.json({ msg: "Saved card successfully retrieved", data: cards });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteCardSaved = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let checkBank = await cardRepository.findOwned(
			req?.user?._id,
			req?.query?.cardId
		);

		if (checkBank) await cardRepository.remove(checkBank?._id);
		else return ErrorResponse(res, 404, "Card not found", "card");

		res.json({
			msg: `${checkBank?.card_number}, deleted`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const withdrawToExternalAccount = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { amount, narration, bank_code, account_name, account_number } =
			req.body;

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		var newAmount = amount,
			percent = Math.ceil((1.6 * Number(amount)) / 100);

		if (percent > 2000) percent = 2000;
		if (Number(amount) >= 2500) {
			newAmount = Number(amount) + Number(percent) + 100;
		} else {
			newAmount = Number(amount) + Number(percent);
		}

		if (!process.env?.PAYSTACK_KEY)
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"paystack"
			);

		try {
			var resMain = await axios.get(`/balance`, {
				baseURL: paystackBaseUrl(),
				headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
			});
		} catch (error) {
			console.log({ error: error.response?.data });
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.message
					? error?.response?.data?.message
					: error?.message
			);
		}

		if (Number(resMain?.data?.data?.[0]?.balance) < Number(newAmount * 100))
			return ErrorResponse(
				res,
				400,
				`Your paystack balance is Insufficient for this withdrawal=> Balance:${numberWithCommas(
					Number(Number(resMain?.data?.data?.[0]?.balance) / 100)
				)}, amount: ${numberWithCommas(Number(newAmount))} +charges`
			);

		try {
			let data2: any = {
				type: "nuban",
				name: account_name,
				account_number,
				bank_code,
				currency: "NGN",
			};
			var res2 = await axios.post(
				`/transferrecipient`,
				{ ...data2 },
				{
					baseURL: paystackBaseUrl(),
					headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
				}
			);
		} catch (error) {
			console.log({ error: error.response?.data }, "one");
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.message
					? error?.response?.data?.message
					: error?.message
			);
		}

		if (!res2?.data?.data?.recipient_code)
			return ErrorResponse(
				res,
				400,
				"Error processing your withdrawal, please try again later"
			);

		try {
			let data3: any = {
				source: "balance",
				amount: Number(amount) * 100,
				recipient: res2?.data?.data?.recipient_code,
				reason: narration,
			};
			var res3 = await axios.post(
				`/transfer	`,
				{ ...data3 },
				{
					baseURL: paystackBaseUrl(),
					headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
				}
			);
			// console.log({ res3: res3.data });
		} catch (error) {
			console.log({ error: error.response?.data }, "two");
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.message
					? error?.response?.data?.message
					: error?.message
			);
		}

		if (!res3?.data?.status)
			return ErrorResponse(
				res,
				400,
				"Error processing your withdrawal, please try again later"
			);

		try {
			var pender = await pendingHistoryRepository.create({
				data: res3?.data?.data,
				statusText: res3?.data?.data?.status,
				user: req?.user?._id,
				amount,
				banks: {
					reciever_name: res2.data?.data?.details?.account_name,
					bank_name: res2.data?.data?.details?.bank_name,
					account_number,
					bank_code,
				},
			});

			if (res3?.data?.data?.status.toLowerCase() === "success") {
				await pendingHistoryRepository.update(pender?._id, {
					data: res3?.data?.data,
					statusText: res3?.data?.data?.status,
					status: true,
				});

				var newNotification = await notificationRepository.create({
					user: req?.user?._id,
					recipients: [req?.user?._id],
					message: `Withdrawal ${res3?.data?.data?.status} of ${
						res3?.data?.data?.currency
					} ₦${numberWithCommas(Number(res3?.data?.data?.amount) / 100)}`,
					title: "Paystack",
					id: pender?._id,
				});
			}
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		res.json({ msg: res3?.data.message });
	} catch (error) {
		if (newNotification) {
			await notificationRepository.remove(newNotification?._id);
		}
		if (pender) {
			await pendingHistoryRepository.remove(pender?._id);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletManualHistory = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.user?.privilege !== "agent") {
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 200,
			};
		}
		if (req?.user?.privilege === "agent") {
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 500,
			};
		}

		const { data, total } = await walletHistoryRepository.pageOfManual(
			req?.userDomain,
			req?.query
		);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: "Wallet successfully retrieved",
			data,
			paginate,
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletBonusHistory = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.user?.privilege === "agent") {
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 500,
			};
		}

		const { data, total } = await bonusRepository.pageOfDomain(
			req?.userDomain,
			req?.query
		);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: "Bonus successfully retrieved",
			data,
			paginate,
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const generateVirtualAccount = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let { firstName, lastName, email } = req.user;

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		var wallet = await walletRepository.findByUser(req?.user?._id);

		if (!wallet) return ErrorResponse(res, 404, "Wallet not found", "wallet");

		if (!process.env?.MONNIFY_SECRET_KEY)
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"monnify"
			);

		try {
			var resAuth = await axios.post(
				`/api/v1/auth/login`,
				{},
				{
					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
					auth: {
						username: process?.env?.MONNIFY_API_KEY,
						password: process?.env?.MONNIFY_SECRET_KEY,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			console.log({ errorAPIMonnify: error.response?.data });
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.error_description
					? error?.response?.data?.error_description
					: error?.message
			);
		}

		try {
			var resMonCheck = await axios.get(
				`/api/v2/bank-transfer/reserved-accounts/${wallet?.wallet_id}`,
				{
					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
					headers: {
						Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			console.log({ errorAPIMonnify: error.response?.data });
		}

		if (!resMonCheck?.data?.responseBody) {
			try {
				let data: any = {
					accountReference: wallet?.wallet_id,
					accountName: `${lastName} ${firstName}`,
					currencyCode: "NGN",
					contractCode: process?.env?.MONNIFY_CONTRACT_CODE,
					customerEmail: email,
					customerName: `${lastName} ${firstName}`,
					getAllAvailableBanks: true,
				};

				var resMon = await axios.post(
					`/api/v2/bank-transfer/reserved-accounts`,
					data,
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
						},
					}
				);
			} catch (error) {
				console.log({ error: error.message });
				console.log({ errorAPIMonnify: error.response?.data });
				return ErrorResponse(
					res,
					400,
					error?.response?.data?.responseMessage
						? error?.response?.data?.responseMessage
						: error?.message
				);
			}
		}

		res.status(201).json({
			status: "Okay",
			msg: resMonCheck?.data?.responseBody
				? `Virtual account exist`
				: `Virtual account successfully generated`,
			data: resMonCheck?.data?.responseBody
				? resMonCheck?.data?.responseBody
				: null,
		});
	} catch (error) {
		console.log(error.message);

		if (process.env?.MONNIFY_SECRET_KEY) {
			if (resMon?.data?.responseBody) {
				await axios.delete(
					`/api/v1/bank-transfer/reserved-accounts/reference/${wallet?.wallet_id}`,
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
						},
					}
				);
			}
		}
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const generateWalletAccount = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let { email, telephone } = req.body;

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		let user = await userRepository.findByEmail(email);

		if (!user) return ErrorResponse(res, 404, "User does not exist", "email");

		var wallet = await walletRepository.findByUser(user?._id);

		if (wallet) return ErrorResponse(res, 404, "User wallet exist", "wallet");

		try {
			var newWallet = await openWallet(user?._id, telephone);
		} catch (error) {
			await walletRepository.remove(newWallet?._id);
			console.log({ error: error.message });
			if (error) return ErrorResponse(res, 400, error.message, "wallet");
		}

		res.status(201).json({
			status: "Okay",
			msg: wallet
				? `Wallet account exist`
				: `Wallet account successfully generated`,
			data: newWallet,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getProviderBalance = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		try {
			var resCheck = await axios.get(
				`/api/${
					process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
				}/wallet/manage-wallet-balance`,
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: {
						Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
					},
				}
			);

			// console.log({ resCheck: resCheck?.data });
		} catch (error) {
			console.log({
				errorAPI: error.response?.data,
				message: error?.message,
			});
			let er = error?.response?.data?.message
				? error?.response?.data?.message
				: error?.message;
			return ErrorResponse(
				res,
				400,
				er === "Server Error" || er?.includes("getaddrinfo")
					? "Service currently unavailable, try again later"
					: er,
				"provider",
				error?.response?.data?.error
					? error?.response?.data?.error?.map(item =>
							item?.param?.includes("honourworld")
								? { ...item, param: process.env?.PROVIDER_API_NAME }
								: item
						)
					: null
			);
		}
		// console.log({ resCheck: resCheck?.data });
		res.json({ data: resCheck?.data?.data });
	} catch (error) {
		console.log(error.message);

		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

// export const fundWalletFlutterwave = async (req: ApiRequest, res: ApiResponse) => {
// 	try {
// 		var usecase = await configRepository.useCases();

// 		if (usecase?.[0]?.fundWallet !== "enable")
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service is currently not available, please try again later",
// 				"fundWallet"
// 			);

// 		if (usecase?.[0]?.fundWalletFlutterwave !== "enable")
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service is currently not available, please try again later",
// 				"fundWalletFlutterwave"
// 			);

// 		if (!process.env?.FLUTTERWAVE_SECRET_KEY)
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service is currently not available, please try again later",
// 				"flutterwave"
// 			);

// 		if (req?.userDomain === "test")
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service not available for test channel",
// 				"domain"
// 			);

// 		let errors = validationResult(req);
// 		if (!errors.isEmpty())
// 			return res.status(400).json({
// 				error: errors.array(),
// 			});

// 		var { payment_data, amount } = req.body,
// 			errArr = [];

// 		if (Number(amount) <= 0)
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"Invalid amount, kindly double check",
// 				"amount"
// 			);

// 		if (usecase?.[0]?.cardFundingMini > Number(amount))
// 			return ErrorResponse(
// 				res,
// 				400,
// 				`Minimum amount that can be initiated is NGN ${numberWithCommas(
// 					Number(usecase?.[0]?.cardFundingMini).toFixed(2)
// 				)}`,
// 				"cardFundingMini"
// 			);
// 		if (usecase?.[0]?.cardFundingMax < Number(amount))
// 			return ErrorResponse(
// 				res,
// 				400,
// 				`Maximum amount that can be initiated is NGN ${numberWithCommas(
// 					Number(usecase?.[0]?.cardFundingMax).toFixed(2)
// 				)}`,
// 				"cardFundingMax"
// 			);

// 		let dataRes = {},
// 			reference = `REF-${getUniquePasscode(10)}-${amount}-${Date.now()}`;

// 		const flw = new Flutterwave(
// 			process.env.FLUTTERWAVE_PUBLIC_KEY,
// 			process.env.FLUTTERWAVE_SECRET_KEY
// 		);

// 		try {
// 			let data = {
// 				email: req?.user?.email,
// 				amount: Number(amount),
// 				tx_ref: reference,
// 				fullname: `${req?.user?.firstName} ${req?.user?.lastName}`,
// 				currency: "NGN",
// 				enckey: process.env.FLUTTERWAVE_ENCRYPTION_KEY,
// 			};

// 			if (!payment_data?.card_number)
// 				errArr?.push({ msg: "Card number required", param: "card_number" });
// 			if (!payment_data?.card_cvv)
// 				errArr?.push({ msg: "Card CVV required", param: "card_cvv" });
// 			if (!payment_data?.card_pin)
// 				errArr?.push({ msg: "Card Pin required", param: "card_pin" });
// 			if (!payment_data?.card_expiry)
// 				errArr?.push({
// 					msg: "Card expiry required",
// 					param: "card_expiry",
// 				});

// 			if (errArr?.length > 0)
// 				return ErrorResponse(res, 400, null, null, errArr);

// 			data = {
// 				...data,
// 				card_number: payment_data?.card_number?.split(" ")?.join(""),
// 				cvv: payment_data?.card_cvv,
// 				expiry_year: `${moment()
// 					.format("YYYY")
// 					?.slice(0, 2)}${payment_data?.card_expiry?.split("/")[1]?.trim()}`,
// 				expiry_month: payment_data?.card_expiry?.split("/")[0]?.trim(),
// 				authorization: {
// 					mode: "pin",
// 					pin: payment_data?.card_pin,
// 				},
// 			};

// 			var res3 = await flw.Charge.card(data);

// 			if (res3?.status !== "success")
// 				return ErrorResponse(res, 400, res3?.message, "flutterwave");

// 			dataRes = await { ...res3?.data };
// 		} catch (error) {
// 			console.log({ error: error.response?.data }, "two");
// 			return ErrorResponse(
// 				res,
// 				400,
// 				error?.response?.data?.data?.message
// 					? error?.response?.data?.data?.message
// 					: error?.response?.data?.message
// 					? error?.response?.data?.message
// 					: error?.message,
// 				"flutterwave"
// 			);
// 		}

// 		if (!res3?.data)
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"Your request could not be processed at this moment, please try again later",
// 				"flutterwave"
// 			);

// 		if (res3?.meta?.authorization?.mode === "redirect")
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"Your request could not be processed at this moment, please try again later",
// 				"flutterwave"
// 			);

// 		if (res3?.data) {
// 			try {
// 				const transactionId = dataRes?.id;
// 				var res1 = await flw.Transaction.verify({ id: transactionId?.toString() });
// 			} catch (error) {
// 				console.log({ error: error.response?.data });
// 				return ErrorResponse(
// 					res,
// 					400,
// 					error?.response?.data?.message
// 						? error?.response?.data?.message
// 						: error?.message
// 				);
// 			}
// 		}

// 		if (res1 && res1?.data?.status === "successful") {
// 			let checkCard = await CardModel.findOne({
// 				card_number: payment_data?.card_number,
// 				user: req?.user?._id,
// 			});

// 			if (!checkCard) {
// 				try {
// 					var resBrand = await axios.get(
// 						`/decision/bin/${payment_data?.card_number
// 							?.split(" ")
// 							?.join("")
// 							?.slice(0, 6)}`,
// 						{
// 							baseURL: "https://api.paystack.co",
// 							headers: {
// 								Authorization: `Bearer ${
// 									process.env?.TEMP_PAYSTACK_KEY
// 										? process.env?.TEMP_PAYSTACK_KEY
// 										: process.env?.PAYSTACK_KEY
// 								}`,
// 							},
// 						}
// 					);
// 					// console.log({ res1: res1?.data });
// 				} catch (error) {
// 					console.log({ error: error.response?.data });
// 					return ErrorResponse(
// 						res,
// 						400,
// 						error?.response?.data?.message
// 							? error?.response?.data?.message
// 							: error?.message
// 					);
// 				}

// 				let newCard = new CardModel({
// 					card_number: payment_data?.card_number,
// 					card_cvv: payment_data?.card_cvv,
// 					card_expiry: payment_data?.card_expiry,
// 					user: req?.user?._id,
// 					brand: resBrand?.data?.data?.brand,
// 					bank: resBrand?.data?.data?.bank,
// 				});

// 				await newCard?.save();
// 			}
// 		}

// 		if (res1 && res1?.data?.status === "successful") {
// 			var walletId = await walletRepository.findByUser(req?.user?._id);

// 			try {
// 				var wallet_item_id = await getSerialNo(res, WalletHistory, `${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
// ?.split(" ")
// ?.join("|")}|WH|W`, {
// 					user: req?.user?._id,
// 					title: "wallet",
// 				});
// 			} catch (error) {
// 				console.log({ error: error.message });
// 				return ErrorResponse(res, 400, error.message);
// 			}

// 			var newWallet = new WalletHistory({
// 				user: req?.user?._id,
// 				prevBalance: walletId?.available,
// 				balance:
// 					walletId?.available +
// 					Number(res1?.data?.amount_settled),
// 				type: "credit",
// 				title: "wallet",
// 				usage: "wallet",
// 				description: `User funded wallet through card payment(flutterwave)`,
// 				data: res1?.data,
// 				amount: Number(res1?.data?.amount_settled),
// 				item_id: wallet_item_id,
// 				status: usecase?.[0]?.autoFund !== "enable" ? false : true,
// 				statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
// 			});
// 			await newWallet?.save();
// 			if (usecase?.[0]?.autoFund === "enable") {
// 				await WalletModel.findOneAndUpdate(
// 					{ user: req?.user?._id },
// 					{
// 						available:
// 							Number(walletId?.available) +
// 							Number(res1?.data?.amount_settled),
// 					},
// 					{ new: true }
// 				);
// 			}
// 		}
// 		console.log({
// 			msg: `Your wallet funding ${res3?.data?.processor_response}`,
// 			data: newWallet
// 				? null
// 				: {
// 						reference: dataRes?.flw_ref,
// 						status: res3?.meta?.authorization?.mode,
// 						authorization: res3?.meta?.authorization,
// 				  },
// 			status: res3?.meta?.authorization?.mode,
// 		});

// 		let dd = {
// 			data: dataRes,
// 			user: req?.user?._id,
// 			amount: Number(res1?.data?.amount_settled),
// 			statusText: dataRes?.status,
// 			type: dataRes?.payment_type,
// 			action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
// 			provider: "flutterwave",
// 		};
// 		var pender = new PendingHistoryModel(
// 			dataRes?.status === "successful" ? { ...dd, wallet: newWallet?._id } : dd
// 		);

// 		await pender?.save();

// 		res.json({
// 			msg: `Your wallet funding ${res3?.data?.processor_response}`,
// 			data: newWallet
// 				? newWallet
// 				: {
// 						reference: dataRes?.flw_ref,
// 						status: res3?.meta?.authorization?.mode,
// 						authorization: res3?.meta?.authorization,
// 				  },
// 			status: res3?.meta?.authorization?.mode,
// 		});
// 	} catch (error) {
// 		if (newWallet) {
// 			await WalletHistory.findByIdAndDelete(newWallet?._id);
// 			if (usecase?.[0]?.autoFund !== "enable") {
// 				await WalletModel.findOneAndUpdate(
// 					{ user: req?.user?._id },
// 					{
// 						available: Number(walletId?.available) - Number(amount),
// 					},
// 					{ new: true }
// 				);
// 			}
// 		}
// 		if (pender) await PendingHistoryModel.findByIdAndDelete(pender?._id);
// 		console.log(error.message);
// 		return res.status(500).json({
// 			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
// 		});
// 	}
// };

// export const updateWalletFundingFlutterwave = async (req: ApiRequest, res: ApiResponse) => {
// 	try {
// 		var usecase = await configRepository.useCases();

// 		if (usecase?.[0]?.fundWallet !== "enable")
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service is currently not available, please try again later",
// 				"fundWallet"
// 			);
// 		if (usecase?.[0]?.fundWalletFlutterwave !== "enable")
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service is currently not available, please try again later",
// 				"fundWalletFlutterwave"
// 			);

// 		if (req?.userDomain === "test")
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service not available for test channel",
// 				"domain"
// 			);

// 		if (!process.env?.FLUTTERWAVE_SECRET_KEY)
// 			return ErrorResponse(
// 				res,
// 				400,
// 				"This service is currently not available, please try again later",
// 				"flutterwave"
// 			);

// 		let errors = validationResult(req);
// 		if (!errors.isEmpty())
// 			return res.status(400).json({
// 				error: errors.array(),
// 			});

// 		let { reference, pin, otp, status } = req.body;

// 		let typeArr = ["otp", "pin"];

// 		if (!typeArr?.includes(status))
// 			return ErrorResponse(res, 400, null, null, [
// 				{
// 					msg: "Validation status not valid",
// 					param: "status",
// 					suggestions: typeArr,
// 				},
// 			]);

// 		let data = { flw_ref: reference };

// 		const flw = new Flutterwave(
// 			process.env.FLUTTERWAVE_PUBLIC_KEY,
// 			process.env.FLUTTERWAVE_SECRET_KEY
// 		);

// 		if (status === typeArr[1]) {
// 			data = { ...data, pin };
// 		} else if (status === typeArr[0]) {
// 			data = { ...data, otp };
// 		}
// 		let dataRes;
// 		try {
// 			var res3 = await flw.Charge.validate({
// 				...data,
// 			});

// 			console.log({ res3 });
// 			dataRes = { ...res3?.data };
// 		} catch (error) {
// 			console.log({ error: error.response?.data }, "two");
// 			return ErrorResponse(
// 				res,
// 				400,
// 				error?.response?.data?.data?.message
// 					? error?.response?.data?.data?.message
// 					: error?.response?.data?.message
// 					? error?.response?.data?.message
// 					: error?.message,
// 				"flutterwave"
// 			);
// 		}

// 		if (dataRes?.status === "successful") {
// 			var walletId = await walletRepository.findByUser(req?.user?._id);

// 			try {
// 				var wallet_item_id = await getSerialNo(res, WalletHistory, `${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
// ?.split(" ")
// ?.join("|")}|WH|W`, {
// 					user: req?.user?._id,
// 					title: "wallet",
// 				});
// 			} catch (error) {
// 				console.log({ error: error.message });
// 				return ErrorResponse(res, 400, error.message);
// 			}
// 			var newWallet = new WalletHistory({
// 				user: req?.user?._id,
// 				prevBalance: Number(walletId?.available),
// 				balance:
// 					Number(walletId?.available) +
// 					Number((dataRes?.amount) - Number(dataRes?.app_fee)),
// 				type: "credit",
// 				title: "wallet",
// 				usage: "wallet",
// 				description: "User funded wallet through card payment(flutterwave)",
// 				data: dataRes,
// 				amount: Number((dataRes?.amount) - Number(dataRes?.app_fee)),
// 				item_id: wallet_item_id,
// 				status: usecase?.[0]?.autoFund !== "enable" ? false : true,
// 				statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
// 			});
// 			await newWallet?.save();
// 			if (usecase?.[0]?.autoFund === "enable") {
// 				await WalletModel.findOneAndUpdate(
// 					{ user: req?.user?._id },
// 					{
// 						available:
// 							Number(walletId?.available) +
// 							Number((dataRes?.amount) - Number(dataRes?.app_fee)),
// 					},
// 					{ new: true }
// 				);
// 			}
// 		}
// 		let dd = {
// 			provider: "flutterwave",
// 			data: dataRes,
// 			statusText: dataRes?.status,
// 			type: "card",
// 			action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
// 		};
// 		await PendingHistoryModel.findOneAndUpdate(
// 			{ "data.flw_ref": reference, "user": req?.user?._id },
// 			dataRes?.status === "successful" ? { ...dd, wallet: newWallet?._id } : dd,
// 			{ new: true }
// 		);

// 		let sende = {
// 			msg: `Your wallet funding: ${res3?.data?.processor_response}`,
// 			data: newWallet
// 				? newWallet
// 				: {
// 						reference: dataRes?.flw_ref,
// 						status: res3?.meta?.authorization?.mode
// 							? res3?.meta?.authorization?.mode
// 							: dataRes?.status,
// 				  },
// 			status: res3?.meta?.authorization?.mode
// 				? res3?.meta?.authorization?.mode
// 				: dataRes?.status,
// 		};

// 		res.json({
// 			...sende,
// 		});
// 	} catch (error) {
// 		console.log(error.message);
// 		return res.status(500).json({
// 			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
// 		});
// 	}
// };

export const fundWalletFlutterwave = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		var usecase = await configRepository.useCases();

		if (usecase?.[0]?.fundWallet !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWallet"
			);

		if (usecase?.[0]?.fundWalletFlutterwave !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWalletFlutterwave"
			);

		if (!process.env?.FLUTTERWAVE_SECRET_KEY)
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"flutterwave"
			);

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { amount, transaction_id } = req.body;

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		if (usecase?.[0]?.cardFundingMini > Number(amount))
			return ErrorResponse(
				res,
				400,
				`Minimum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.cardFundingMini).toFixed(2)
				)}`,
				"cardFundingMini"
			);

		const flw = new Flutterwave(
			process.env.FLUTTERWAVE_PUBLIC_KEY,
			process.env.FLUTTERWAVE_SECRET_KEY
		);
		try {
			const transactionId = transaction_id;
			var res1 = await flw.Transaction.verify({
				id: transaction_id?.toString(),
			});
		} catch (error) {
			console.log({ error: error.response?.data }, "hi here");
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.message
					? error?.response?.data?.message
					: error?.message
			);
		}

		if (!res1 || res1?.data?.status !== "successful")
			return ErrorResponse(
				res,
				400,
				res1?.data?.processor_response
					? res1?.data?.processor_response
					: `Your request could not be completed at this moment, please check back later`,
				"status"
			);

		// from here on only Flutterwave's answer is believed: the reference, the figures and who paid
		const paymentReference = String(res1?.data?.flw_ref || "");
		if (!paymentReference) return fundingNeedsReference(res);
		if (
			res1?.data?.currency !== CURRENCY ||
			!samePerson(
				flutterwavePayer(res1?.data?.customer?.email),
				req?.user?.email
			)
		)
			return notTheirPayment(res);

		let findTransaction =
			await walletHistoryRepository.findByFlutterwaveRef(paymentReference);

		if (findTransaction)
			return ErrorResponse(
				res,
				400,
				`Possible duplicate transaction, please check back later`,
				"flw_ref"
			);

		// The payment is verified as successful. Credit it ONCE per Flutterwave reference (ISS-0041): the
		// webhook for the same payment, or asking again, never credits a second time.
		const settled = Number(res1?.data?.amount_settled);
		// checked on what Flutterwave says was paid, not on the amount the browser sends
		const held = overCardLimit(
			Math.max(Number(res1?.data?.amount) || 0, settled),
			usecase?.[0]
		);
		const credit = usecase?.[0]?.autoFund === "enable" && !held;
		const kept = markOverLimit(res1?.data, held);
		const funded = await recordFunding({
			provider: "flutterwave",
			reference: paymentReference,
			userId: req?.user?._id,
			amount: settled,
			credit,
			history: {
				deviceProperties: req?.deviceInfo,
				description: `User funded wallet through card payment(flutterwave)`,
				data: kept,
				status: credit,
				statusText: credit ? "funded" : "pending",
			},
			// a payment started from the app carries the serial number the app made up
			itemId: generated =>
				res1?.data?.tx_ref?.includes(`WH|W`) ? res1?.data?.tx_ref : generated,
			pending: {
				data: kept,
				amount: settled,
				statusText: res1?.data?.status,
				type: credit ? res1?.data?.payment_type : "card",
				action: credit ? "approved" : "pending",
				provider: "flutterwave",
			},
		});
		if (funded.duplicate)
			return ErrorResponse(
				res,
				400,
				`Possible duplicate transaction, please check back later`,
				"flw_ref"
			);
		if (held) await notifyHeldFunding(req?.user?._id, "Flutterwave", settled);
		else
			await payReferralAfterFunding(
				req,
				res,
				usecase,
				res1?.data?.amount_settled,
				"flutterwave"
			);

		res.json({
			msg: held
				? HELD_OVER_LIMIT
				: `Your wallet funding ${res1?.data?.processor_response}`,
			data: funded.history,
			status: res1?.data?.status,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const generateVirtualAccountCebiz = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		var wallet = await walletRepository.findByUser(req?.user?._id);

		if (!wallet) return ErrorResponse(res, 404, "Wallet not found", "wallet");

		if (!process.env?.CEBIZ_API_KEY)
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"cebiz"
			);

		try {
			var resAuth = await axios.post(
				`/api/user/usersignup`,
				{
					email: req?.user?.email,
					phone_number: req?.user?.telephone,
					full_name: `${req?.user?.lastName} ${req?.user?.firstName}`,
					last_name: req?.user?.lastName,
					organisation_id: process.env?.CEBIZ_ORGANISATION_ID,
				},
				{
					baseURL: process?.env?.CEBIZ_API_ENPOINT,
					headers: {
						Authorization: process.env?.CEBIZ_API_KEY,
					},
				}
			);

			await walletRepository.setCebizWallet(
				wallet?._id,
				resAuth?.data?.user?.user_wallet_id
			);
		} catch (error) {
			console.log({ error: error.message });
			console.log({ errorAPICebiz: error.response?.data });
			return ErrorResponse(res, 400, error?.response?.data?.message, "cebiz");
		}

		try {
			var resMonCheck = await axios.post(
				`/api/v1/start`,
				{
					user_wallet: resAuth?.data?.user?.user_wallet_id,
					service_code: "GENERATE_ACCOUNT",
				},
				{
					baseURL: process?.env?.CEBIZ_API_ENPOINT,
					headers: {
						Authorization: process.env?.CEBIZ_API_KEY,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			console.log({ errorAPICebiz: error.response?.data });
			return ErrorResponse(res, 400, error?.response?.data?.message, "cebiz");
		}

		res.status(201).json({
			status: "Okay",
			msg: `Virtual account successfully generated`,
			data: resMonCheck?.data?.data,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletProviderStat = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let { year } = req?.query;

		if (!year) year = moment().format("YYYY");

		const stats = await pendingHistoryRepository.fundingByProvider();
		const dash1Flutter = stats.flutterwave.monthly,
			dash2Flutter = stats.flutterwave.daily,
			dash3Flutter = stats.flutterwave.weekly,
			dash1Monnify = stats.monnify.monthly,
			dash2Monnify = stats.monnify.daily,
			dash3Monnify = stats.monnify.weekly,
			dash1Paystack = stats.paystack.monthly,
			dash2Paystack = stats.paystack.daily,
			dash3Paystack = stats.paystack.weekly,
			dash1Budpay = stats.budpay.monthly,
			dash2Budpay = stats.budpay.daily,
			dash3Budpay = stats.budpay.weekly,
			dash1Manual = stats.manual.monthly,
			dash2Manual = stats.manual.daily,
			dash3Manual = stats.manual.weekly;

		let daily = [],
			weekly = [],
			monthly = [];

		for (let m = 1; m < 13; m++) {
			let findFlutterMonthly = dash1Flutter?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findMonnifyMonthly = dash1Monnify?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findPaystackMonthly = dash1Paystack?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findBudpayMonthly = dash1Budpay?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findManualMonthly = dash1Manual?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			monthly?.push({
				month: m,
				monnifyCount: findMonnifyMonthly?.count ? findMonnifyMonthly?.count : 0,
				monnifyTotal: findMonnifyMonthly?.total ? findMonnifyMonthly?.total : 0,
				flutterCount: findFlutterMonthly?.count ? findFlutterMonthly?.count : 0,
				flutterTotal: findFlutterMonthly?.total ? findFlutterMonthly?.total : 0,
				paystackCount: findPaystackMonthly?.count
					? findPaystackMonthly?.count
					: 0,
				paystackTotal: findPaystackMonthly?.total
					? findPaystackMonthly?.total
					: 0,
				budpayCount: findBudpayMonthly?.count ? findBudpayMonthly?.count : 0,
				budpayTotal: findBudpayMonthly?.total ? findBudpayMonthly?.total : 0,
				manualCount: findManualMonthly?.count ? findManualMonthly?.count : 0,
				manualTotal: findManualMonthly?.total ? findManualMonthly?.total : 0,
			});
		}
		for (let w = 1; w < 53; w++) {
			let findFlutterWeekly = dash3Flutter?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findMonnifyWeekly = dash3Monnify?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findPaystackWeekly = dash3Paystack?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findBudpayWeekly = dash3Budpay?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findManualWeekly = dash3Manual?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			weekly?.push({
				week: w,
				monnifyCount: findMonnifyWeekly?.count ? findMonnifyWeekly?.count : 0,
				monnifyTotal: findMonnifyWeekly?.total ? findMonnifyWeekly?.total : 0,
				flutterCount: findFlutterWeekly?.count ? findFlutterWeekly?.count : 0,
				flutterTotal: findFlutterWeekly?.total ? findFlutterWeekly?.total : 0,
				paystackCount: findPaystackWeekly?.count
					? findPaystackWeekly?.count
					: 0,
				paystackTotal: findPaystackWeekly?.total
					? findPaystackWeekly?.total
					: 0,
				budpayCount: findBudpayWeekly?.count ? findBudpayWeekly?.count : 0,
				budpayTotal: findBudpayWeekly?.total ? findBudpayWeekly?.total : 0,
				manualCount: findManualWeekly?.count ? findManualWeekly?.count : 0,
				manualTotal: findManualWeekly?.total ? findManualWeekly?.total : 0,
			});
		}
		for (let d = 1; d < 367; d++) {
			let findFlutterDaily = dash2Flutter?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findMonnifyDaily = dash2Monnify?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findPaystackDaily = dash2Paystack?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findBudpayDaily = dash2Budpay?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findManualDaily = dash2Manual?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			daily?.push({
				day: d,
				monnifyCount: findMonnifyDaily?.count ? findMonnifyDaily?.count : 0,
				monnifyTotal: findMonnifyDaily?.total ? findMonnifyDaily?.total : 0,
				flutterCount: findFlutterDaily?.count ? findFlutterDaily?.count : 0,
				flutterTotal: findFlutterDaily?.total ? findFlutterDaily?.total : 0,
				paystackCount: findPaystackDaily?.count ? findPaystackDaily?.count : 0,
				paystackTotal: findPaystackDaily?.total ? findPaystackDaily?.total : 0,
				budpayCount: findBudpayDaily?.count ? findBudpayDaily?.count : 0,
				budpayTotal: findBudpayDaily?.total ? findBudpayDaily?.total : 0,
				manualCount: findManualDaily?.count ? findManualDaily?.count : 0,
				manualTotal: findManualDaily?.total ? findManualDaily?.total : 0,
			});
		}

		let main: any = {
			msg: "Wallet statistics successfully retrieved",
			data: {
				monthly,
				weekly,
				daily,
			},
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const debitWallet = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { history, person, amount } = await debitUserWallet(
			purchaseContextOf(req),
			req?.body
		);
		res.json({
			msg: `${person?.lastName} ${
				person?.firstName
			} wallet debitted with NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)}`,
			data: {
				...fieldsOf(history),
				user: {
					email: person?.email,
					lastName: person?.lastName,
					firstName: person?.firstName,
					telephone: person?.telephone,
				},
			},
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const setWalletPin = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { pin, oldPin } = req.body,
			errArr = [];

		if (pin.length !== 4)
			errArr.push({ msg: "Pin expected to be 4 digits", param: "pin" });

		if (!/^\d+$/.test(pin))
			errArr.push({ msg: "Pin can only contain digits", param: "pin" });

		if (errArr.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		let wallet = await walletRepository.findByUser(req?.user?._id);
		if (!wallet) return ErrorResponse(res, 404, "Wallet not found", "wallet");
		if (req?.method?.toUpperCase() === "PUT") {
			if (!wallet?.wallet_pin)
				return ErrorResponse(
					res,
					404,
					"Wallet pin not yet set for an update",
					"wallet"
				);

			// the old PIN first, and nothing about the new one unless it is right: saying "cannot be the same" to
			// someone with a wrong old PIN told them the current PIN
			await checkWalletPin(req?.user?._id, wallet.wallet_pin, oldPin, {
				msg: "Invalid old pin...",
				param: "oldPin",
			});

			if (!pin || pin.length !== 4)
				errArr.push({
					msg: `${pin}, Pin length required of 4...`,
					param: "pin",
				});

			let isMatch2 = await bcrypt.compare(pin, wallet?.wallet_pin);

			// If error
			if (isMatch2)
				errArr.push({
					msg: "Old pin and intending new pin cannot be the same...",
					param: "pin",
				});
		}
		if (req?.method?.toUpperCase() === "POST")
			if (wallet?.wallet_pin)
				return ErrorResponse(
					res,
					404,
					"Wallet pin has already been set",
					"wallet"
				);

		if (errArr.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		let salt = await bcrypt.genSalt(12);
		let savedPin = await bcrypt.hash(pin, salt);

		await walletRepository.setPin(wallet?._id, savedPin);

		let newWallet = await walletRepository.findByUser(req?.user?._id);

		res.json({
			msg: "Wallet pin successfully set",
			data: {
				...fieldsOf(newWallet),
				wallet_pin: newWallet?.wallet_pin ? true : false,
			},
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const generateTransactionReference = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let usecase = await configRepository.useCases(),
			{ amount } = req?.query;

		if (usecase?.[0]?.cardFundingMini > Number(amount))
			return ErrorResponse(
				res,
				400,
				`Minimum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.cardFundingMini).toFixed(2)
				)}`,
				"cardFundingMini"
			);

		if (usecase?.[0]?.cardFundingMax < Number(amount))
			return ErrorResponse(
				res,
				400,
				`Maximum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.cardFundingMax).toFixed(2)
				)}`,
				"cardFundingMax"
			);

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id = await walletHistoryRepository.nextSerial(
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|W`,
				{
					user: req?.user?._id,
					title: "wallet",
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		res.json({
			msg: "Transaction reference generated successfully",
			data: wallet_item_id,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const fundWalletMonnify = async (req: ApiRequest, res: ApiResponse) => {
	try {
		var usecase = await configRepository.useCases();

		if (usecase?.[0]?.fundWallet !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWallet"
			);

		if (usecase?.[0]?.fundWalletMonnifyCard !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"fundWalletMonnifyCard"
			);

		if (!process.env?.MONNIFY_API_KEY)
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"monnify"
			);

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		// let { transactionReference } = req?.body;

		// if (process.env?.MONNIFY_SECRET_KEY) {
		// 	try {
		// 		var resAuth = await axios.post(
		// 			`/api/v1/auth/login`,
		// 			{},
		// 			{
		// 				baseURL: process?.env?.MONNIFY_API_ENDPOINT,
		// 				auth: {
		// 					username: process?.env?.MONNIFY_API_KEY,
		// 					password: process?.env?.MONNIFY_SECRET_KEY,
		// 				},
		// 			}
		// 		);
		// 	} catch (error) {
		// 		console.log({ error: error.message });
		// 		console.log({ errorAPIMonnify: error.response?.data });
		// 		return ErrorResponse(
		// 			res,
		// 			400,
		// 			error?.response?.data?.error_description
		// 				? error?.response?.data?.error_description
		// 				: error?.message
		// 		);
		// 	}
		// 	if (resAuth?.data?.responseBody?.accessToken) {
		// 		console.log(
		// 			{
		// 				dat: resAuth?.data?.responseBody,
		// 			},
		// 			"hi"
		// 		);
		// 		try {
		// 			console.log({
		// 				ref: transactionReference,
		// 				ref2: req?.body?.transactionReference,
		// 			});
		// 			var resMon = await axios.get(
		// 				`/api/v2/transactions/${req?.body?.transactionReference}`,
		// 				{
		// 					baseURL: process?.env?.MONNIFY_API_ENDPOINT,
		// 					headers: {
		// 						Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
		// 					},
		// 				}
		// 			);
		// 			console.log({ dataMon: resMon?.data?.responseBody });
		// 		} catch (error) {
		// 			console.log({ error: error.message });
		// 			console.log({ errorAPIMonnify: error.response?.data });
		// 			return ErrorResponse(
		// 				res,
		// 				400,
		// 				error?.response?.data?.responseMessage
		// 					? error?.response?.data?.responseMessage
		// 					: error?.message
		// 			);
		// 		}
		// 	}
		// }

		// var walletId = await walletRepository.findByUser(req?.user?._id);

		// if (resMon?.data?.responseBody?.paymentStatus === "PAID") {
		// 	var eventData = resMon?.data?.responseBody;

		// 	let findPender = await PendingHistoryModel?.findOne({
		// 		"data.transactionReference": eventData?.transactionReference,
		// 	});

		// 	if (!findPender && walletId) {
		// 		try {
		// 			var wallet_item_id = await getSerialNo(
		// 				res,
		// 				WalletHistory,
		// 				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
		// 					?.split(" ")
		// 					?.join("|")}|WH|W`,
		// 				{
		// 					user: walletId?.user,
		// 					title: "wallet",
		// 				}
		// 			);
		// 		} catch (error) {
		// 			console.log({ error: error.message });
		// 			return ErrorResponse(res, 400, error.message);
		// 		}

		// 		var newWallet = new WalletHistory({
		// 			user: walletId?.user,
		// 			prevBalance: walletId?.available,
		// 			balance: walletId?.available + Number(eventData?.settlementAmount),
		// 			type: "credit",
		// 			title: "wallet",
		// 			usage: "wallet",
		// 			description: `User funded wallet through ${
		// 				eventData?.product?.type?.toUpperCase() === "RESERVED_ACCOUNT"
		// 					? "virtual account"
		// 					: eventData?.paymentMethod?.trim()?.toLowerCase()
		// 			}`,
		// 			data: eventData,
		// 			amount: Number(eventData?.settlementAmount),
		// 			item_id:
		// 				eventData?.product?.type?.toUpperCase() !== "RESERVED_ACCOUNT"
		// 					? eventData?.product?.reference?.includes("WH|W")
		// 						? eventData?.product?.reference
		// 						: wallet_item_id
		// 					: wallet_item_id,
		// 			status: usecase?.[0]?.autoFund !== "enable" ? false : true,
		// 			statusText:
		// 				usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
		// 		});
		// 		await newWallet?.save();
		// 		if (usecase?.[0]?.autoFund === "enable") {
		// 			await WalletModel.findOneAndUpdate(
		// 				{ user: walletId?.user },
		// 				{
		// 					available:
		// 						Number(walletId?.available) +
		// 						Number(eventData?.settlementAmount),
		// 				},
		// 				{ new: true }
		// 			);
		// 		}
		// 		let pender = new PendingHistoryModel({
		// 			data: eventData,
		// 			user: walletId?.user,
		// 			amount: eventData?.settlementAmount,
		// 			statusText: eventData?.paymentStatus,
		// 			status: true,
		// 			type:
		// 				eventData?.product?.type?.toUpperCase() === "RESERVED_ACCOUNT"
		// 					? "virtual"
		// 					: eventData?.paymentMethod?.trim()?.toLowerCase(),
		// 			action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
		// 			wallet: newWallet,
		// 			provider: "monnify",
		// 		});

		// 		await pender?.save();

		// 		let newNotification = new NotificationModel({
		// 			user: walletId?.user,
		// 			title: "Monnify",
		// 			recipients: [walletId?.user],
		// 			message: `Wallet funding ${
		// 				eventData?.paymentMethod
		// 			} of NGN ${numberWithCommas(eventData?.settlementAmount)} ${
		// 				eventData?.paymentStatus
		// 			}: ${eventData?.paymentDescription}`,
		// 		});
		// 		await newNotification?.save();
		// 	}
		// }

		res.json({
			msg: `Your wallet funding ${req?.body?.status}, ${
				req?.body?.status === "SUCCESS"
					? "your wallet will be credited upon approval from payment gateway provider"
					: ""
			}`,
			data: null,
			status: req?.body?.status,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletFundingHistory = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 500,
		};

		let { provider, search } = req?.query;
		// a provider nobody has paid through yet answers an empty list, not "Invalid provider type"
		if (!isFundingProvider(provider))
			return ErrorResponse(
				res,
				400,
				`${provider}, Invalid provider type`,
				"provider"
			);

		const { data, total } =
			await pendingHistoryRepository.pageOfProviderFundings(
				{ provider, search },
				req?.query
			);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: `${provider} funding wallet successfully retrieved`,
			data,
			paginate,
			search,
		};

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

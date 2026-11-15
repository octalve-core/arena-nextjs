import type { ApiRequest, ApiResponse } from "../../http/types";
import axios from "axios";
import { validationResult } from "express-validator";
import moment from "moment";
import mongoose from "mongoose";
import { isValidObjectId } from "../../middleware/auth";
import {
	APIfeatures,
	ErrorResponse,
	getUniquePasscode,
	numberWithCommas,
	pagination,
} from "../../lib/api-helpers";
import CardModel from "../../models/card.model";
import NotificationModel from "../../models/notification.model";
import PendingHistoryModel from "../../models/pending-history.model";
import TransactionModel from "../../models/transaction.model";
import UserModel from "../../models/user.model";
import WalletHistory from "../../models/wallet-history.model";
import WalletModel from "../../models/wallet.model";
import { getSerialNo } from "../data/data.controller";
import crypto from "crypto";
import sha512 from "js-sha512";
import UseCaseModel from "../../models/use-case.model";
import Flutterwave from "flutterwave-node-v3";
import BonusModel from "../../models/bonus.model";
import { referralSystem } from "../electricity/electricity.controller";
import bcrypt from "bcryptjs";
import { client } from "../../lib/cache";
import { hmacSha512, rawBodyOf, signatureValid } from "../../lib/webhook";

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

		console.log({ body: req?.body }, "cebiz");
		if (
			eventType?.split(".")[0] === "transaction" &&
			eventType?.split(".")[1] === "successful"
		) {
			var usecase = await UseCaseModel.find();

			var walletId = await WalletModel.findOne({
				wallet_id: customer?.wallet_id,
			});

			let findPender = await PendingHistoryModel?.findOne({
				"data.data.reference": data?.reference,
			});
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();

			if (!findPender && walletId) {
				try {
					var wallet_item_id = await getSerialNo(
						res,
						WalletHistory,
						`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
							?.split(" ")
							?.join("|")}|WH|W`,
						{
							user: walletId?.user,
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

				var newWallet = new WalletHistory({
					user: walletId?.user,
					prevBalance: walletId?.available,
					balance: walletId?.available + Number(data?.amount),
					type: "credit",
					title: "wallet",
					usage: "wallet",
					description: "User funded wallet through virtual account(Cebiz)",
					data: { data, customer },
					amount: Number(data?.amount),
					item_id: wallet_item_id,
					status: usecase?.[0]?.autoFund !== "enable" ? false : true,
					statusText:
						usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
				});
				await newWallet?.save();
				if (usecase?.[0]?.autoFund === "enable") {
					await WalletModel.findOneAndUpdate(
						{ user: walletId?.user },
						{
							available: Number(walletId?.available) + Number(data?.amount),
						},
						{ new: true }
					);
				}
				let pender = new PendingHistoryModel({
					data: { data, customer },
					user: walletId?.user,
					amount: data?.amount,
					statusText: eventType?.split(".")[1],
					status: true,
					type: "virtual",
					action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
					wallet: newWallet,
					provider: "cebiz",
				});

				await pender?.save();

				let newNotification = new NotificationModel({
					user: walletId?.user,
					title: "Cebiz",
					recipients: [walletId?.user],
					message: `Wallet funding ${data?.cahnnel} of NGN ${numberWithCommas(
						data?.amount
					)} ${eventType?.split(".")[1]}`,
				});
				await newNotification?.save();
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
		console.log({ data, event }, "webhook");

		if (!signatureValid(hash, req.headers["x-paystack-signature"])) {
			return ErrorResponse(res, 400, "Invalid signature");
		}
		let eventSplit = event?.split(".");

		if (eventSplit?.[0] === "customeridentification") {
			let user = await UserModel?.findOne({ email: data?.email }),
				wallet = await WalletModel?.findOne({ user: user?._id });

			await WalletModel?.findByIdAndUpdate(
				wallet?._id,
				{
					customeridentification:
						eventSplit?.[1] === "failed"
							? { ...data, reason: req?.body?.reason }
							: data,
				},
				{ new: true }
			);
			if (eventSplit?.[1] === "failed") {
				let findAgent = await UserModel?.findOne({ privilege: "agent" });
				let newNotification = new NotificationModel({
					user: user?._id,
					title: "Paystack",
					recipients: [findAgent?._id, user?._id],
					message: `Customer identification failed: ${req?.body?.reason}`,
				});

				await newNotification?.save();
			}
		}

		if (eventSplit?.[0] === "charge") {
			// Idempotency key: the TRANSACTION reference, in both shapes a pending record can have (the webhook
			// stores the event data, `data.reference`; the client-verify path stores Paystack's response,
			// `data.data.reference`). Guarded: an undefined value would match any record without a reference.
			const reference =
				typeof data?.reference === "string" ? data.reference : "";
			let findPender = reference
				? await PendingHistoryModel?.findOne({
						$or: [
							{ "data.reference": reference },
							{ "data.data.reference": reference },
						],
					})
				: null;
			if (findPender) {
				if (findPender?.statusText?.toLowerCase() !== "success") {
					await PendingHistoryModel?.findByIdAndUpdate(
						findPender?._id,
						{
							status:
								eventSplit?.[1]?.toLowerCase() === "success" ? true : false,
							statusText: eventSplit?.[1],
							data: req?.body?.reason
								? { ...data, reason: req?.body?.reason }
								: data,
						},
						{ new: true }
					);
					if (eventSplit?.[1] === "success") {
						var walletId = await WalletModel.findOne({
							user: findPender?.user,
						});
						let today = moment(moment().subtract(24, "hours"));
						let date = today.toISOString();

						try {
							var wallet_item_id = await getSerialNo(
								res,
								WalletHistory,
								`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
									?.split(" ")
									?.join("|")}|WH|W`,
								{
									user: findPender?.user,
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

						var newWallet = new WalletHistory({
							user: findPender?.user,
							prevBalance: walletId?.available,
							balance: walletId?.available + Number(findPender?.amount),
							type: "credit",
							title: "wallet",
							usage: "wallet",
							description: `User funded wallet: ${data?.gateway_response} through card payment`,
							data,
							amount: findPender?.amount,
							item_id: wallet_item_id,
						});
						await newWallet?.save();
						await WalletModel.findOneAndUpdate(
							{ user: findPender?.user },
							{
								available:
									Number(walletId?.available) + Number(findPender?.amount),
							},
							{ new: true }
						);
					}
					let newNotification = new NotificationModel({
						user: findPender?.user,
						title: "Paystack",
						recipients: [findPender?.user],
						message: `Transaction wallet funding of NGN ${numberWithCommas(
							findPender?.amount
						)} ${eventSplit?.[1]}: ${data?.gateway_response}`,
					});
					await newNotification?.save();
				}
			}
			if (!findPender) {
				let userFind = await UserModel?.findOne({
					email: data?.customer?.email,
				});
				if (eventSplit?.[1] === "success") {
					var walletId = await WalletModel.findOne({ user: userFind?._id });
					let today = moment(moment().subtract(24, "hours"));
					let date = today.toISOString();
					try {
						var wallet_item_id = await getSerialNo(
							res,
							WalletHistory,
							`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
								?.split(" ")
								?.join("|")}|WH|W`,
							{
								user: userFind?._id,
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

					var newWallet = new WalletHistory({
						user: userFind?._id,
						prevBalance: walletId?.available,
						balance: walletId?.available + Number(data?.amount / 100),
						type: "credit",
						title: "wallet",
						usage: "wallet",
						description: "User funded wallet through card payment",
						data,
						amount: Number(data?.amount / 100),
						item_id: wallet_item_id,
					});
					await newWallet?.save();
					await WalletModel.findOneAndUpdate(
						{ user: userFind?._id },
						{
							available:
								Number(walletId?.available) + Number(data?.amount / 100),
						},
						{ new: true }
					);
					let usecase = await UseCaseModel.find();
					await referralSystem(
						req,
						res,
						usecase,
						data?.amount / 100,
						"paystack",
						"wallet"
					);

					let pender = new PendingHistoryModel({
						data: data,
						user: userFind?._id,
						amount: data?.amount / 100,
						statusText: data?.status,
						status: true,
					});

					await pender?.save();
				}
				let newNotification = new NotificationModel({
					user: userFind?._id,
					title: "Paystack",
					recipients: [userFind?._id],
					message: `Wallet funding of NGN ${numberWithCommas(
						data?.amount / 100
					)} ${eventSplit?.[1]}: ${data?.reason}`,
				});
				await newNotification?.save();
			}
		}

		if (eventSplit?.[0] === "transfer") {
			const transferCode =
				typeof data?.transfer_code === "string" ? data.transfer_code : "";
			let findPender = transferCode
				? await PendingHistoryModel?.findOne({
						"data.transfer_code": transferCode,
					})
				: null;

			if (findPender?.statusText?.toLowerCase() !== "success") {
				await PendingHistoryModel?.findByIdAndUpdate(
					findPender?._id,
					{
						status: eventSplit?.[1]?.toLowerCase() === "success" ? true : false,
						statusText: eventSplit?.[1],
						data: req?.body?.reason
							? { ...data, reason: req?.body?.reason }
							: data,
					},
					{ new: true }
				);
			}

			let newNotification = new NotificationModel({
				user: findPender?.user,
				title: "Paystack",
				recipients: [findPender?.user],
				message: `Withdrawal of NGN ${numberWithCommas(findPender?.amount)} ${
					eventSplit?.[1]
				}: ${data?.reason}`,
			});
			await newNotification?.save();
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
		console.log(
			{ body: eventData, customer: eventData?.customer, eventType },
			"monnify-webhook"
		);

		var usecase = await UseCaseModel.find(),
			walletId;

		if (eventData?.product?.type?.toUpperCase() === "RESERVED_ACCOUNT") {
			walletId = await WalletModel.findOne({
				wallet_id: eventData?.product?.reference,
			});
		} else {
			let userId = await UserModel.findOne({
				email: eventData?.customer?.email,
			});
			if (userId) {
				walletId = await WalletModel.findOne({ user: userId?._id });
			}
		}

		let findPender = await PendingHistoryModel?.findOne({
			"data.transactionReference": eventData?.transactionReference,
		});

		let today = moment(moment().subtract(24, "hours"));
		let date = today.toISOString();

		if (!findPender && walletId) {
			try {
				var wallet_item_id = await getSerialNo(
					res,
					WalletHistory,
					`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
						?.split(" ")
						?.join("|")}|WH|W`,
					{
						user: walletId?.user,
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

			var newWallet = new WalletHistory({
				user: walletId?.user,
				prevBalance: walletId?.available,
				balance: walletId?.available + Number(eventData?.settlementAmount),
				type: "credit",
				title: "wallet",
				usage: "wallet",
				description: `User funded wallet through ${
					eventData?.product?.type?.toUpperCase() === "RESERVED_ACCOUNT"
						? "virtual account"
						: eventData?.paymentMethod?.trim()?.toLowerCase()
				}`,
				data: eventData,
				amount: Number(eventData?.settlementAmount),
				item_id:
					eventData?.product?.type?.toUpperCase() !== "RESERVED_ACCOUNT"
						? eventData?.product?.reference?.includes("WH|W")
							? eventData?.product?.reference
							: wallet_item_id
						: wallet_item_id,
				status: usecase?.[0]?.autoFund !== "enable" ? false : true,
				statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
			});
			await newWallet?.save();
			if (usecase?.[0]?.autoFund === "enable") {
				await WalletModel.findOneAndUpdate(
					{ user: walletId?.user },
					{
						available:
							Number(walletId?.available) + Number(eventData?.settlementAmount),
					},
					{ new: true }
				);
			}

			await referralSystem(
				req,
				res,
				usecase,
				eventData?.settlementAmount,
				"monnify",
				"wallet"
			);
			let pender = new PendingHistoryModel({
				data: eventData,
				user: walletId?.user,
				amount: eventData?.settlementAmount,
				statusText: eventType,
				status: true,
				type:
					eventData?.product?.type?.toUpperCase() === "RESERVED_ACCOUNT"
						? "virtual"
						: eventData?.paymentMethod?.trim()?.toLowerCase(),
				action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
				wallet: newWallet,
				provider: "monnify",
			});

			await pender?.save();

			let newNotification = new NotificationModel({
				user: walletId?.user,
				title: "Monnify",
				recipients: [walletId?.user],
				message: `Wallet funding ${
					eventData?.paymentMethod
				} of NGN ${numberWithCommas(
					eventData?.settlementAmount
				)} ${eventType}: ${eventData?.paymentDescription}`,
			});
			await newNotification?.save();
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
		console.log({ body: data, event }, "flutterwave-webhook"); // never log the hash: it is the shared secret

		if (!signatureValid(hash, req.headers["verif-hash"])) {
			return ErrorResponse(res, 400, "Invalid signature");
		}

		var usecase = await UseCaseModel.find();

		let userFind = await UserModel.findOne({ email: data?.customer?.email });

		var walletId = await WalletModel.findOne({
			user: userFind?._id,
		});

		let findPender = await PendingHistoryModel?.findOne({
			"data.flw_ref": data?.flw_ref,
		});

		if (!findPender && walletId && data?.status?.includes("success")) {
			const flw = new Flutterwave(
				process.env.FLUTTERWAVE_PUBLIC_KEY,
				process.env.FLUTTERWAVE_SECRET_KEY
			);

			try {
				const transactionId = data?.id;
				var res1 = await flw.Transaction.verify({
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

			if (res1 && res1?.data?.status === "successful") {
				try {
					let today = moment(moment().subtract(24, "hours"));
					let date = today.toISOString();
					var wallet_item_id = await getSerialNo(
						res,
						WalletHistory,
						`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
							?.split(" ")
							?.join("|")}|WH|W`,
						{
							user: walletId?.user,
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

				let factorAmount = Number(data?.amount) - Number(data?.app_fee);

				var newWallet = new WalletHistory({
					user: walletId?.user,
					prevBalance: walletId?.available,
					balance: walletId?.available + Number(factorAmount),
					type: "credit",
					title: "wallet",
					usage: "wallet",
					description: `User funded wallet through ${data?.payment_type}, (flutterwave)`,
					data,
					amount: Number(factorAmount),
					item_id: wallet_item_id,
					status: usecase?.[0]?.autoFund !== "enable" ? false : true,
					statusText:
						usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
				});
				await newWallet?.save();
				if (usecase?.[0]?.autoFund === "enable") {
					await WalletModel.findOneAndUpdate(
						{ user: walletId?.user },
						{
							available: Number(walletId?.available) + Number(factorAmount),
						},
						{ new: true }
					);
				}

				await referralSystem(
					req,
					res,
					usecase,
					factorAmount,
					"flutterwave",
					"wallet"
				);

				let newNotification = new NotificationModel({
					user: walletId?.user,
					title: "Flutterwave",
					recipients: [walletId?.user],
					message: `Wallet funding ${
						data?.payment_type
					} of NGN ${numberWithCommas(factorAmount)} ${data?.status}: ${
						data?.narration
					}`,
				});
				await newNotification?.save();

				let dd: any = {
					data,
					user: walletId?.user,
					amount: factorAmount,
					statusText: data?.status,
					status: true,
					type: data?.payment_type,
					action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
					provider: "flutterwave",
				};
				let pender = new PendingHistoryModel(
					newWallet ? { ...dd, wallet: newWallet } : dd
				);

				await pender?.save();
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

		let find: any = { domain: req?.userDomain };

		let typeArr = ["all", "commission", "bonus", "wallet", "referral"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 404, "Wallet type not found");

		if (type && type === "all") {
			if (req?.user?.privilege !== "agent") {
				find = { ...find, user: req?.user?._id };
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
		} else {
			find = { ...find, user: req?.user?._id };
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 100,
			};
		}

		if (type && type !== "all") {
			if (!user) {
				find = { ...find, title: type };
			} else {
				let checkId = isValidObjectId(user);

				if (!checkId) return ErrorResponse(res, 404, "User not found", "user");
				let checkUser = await UserModel.findById(user);
				if (!checkUser)
					return ErrorResponse(res, 404, "User not found", "user", [
						{
							msg: "Type not valid",
							param: "type",
							suggestions: typeArr,
						},
					]);
				find = { ...find, user };
			}
		}

		if (search) {
			let find2 = [
				{
					item_id: { $regex: search, $options: "i" },
				},
				{
					description: { $regex: search, $options: "i" },
				},
			];
			if (!isNaN(search)) {
				find2 = [
					...find2,
					{
						// @ts-expect-error typing debt: legacy JS, not yet typed
						prevBalance: search,
					},
					{
						// @ts-expect-error typing debt: legacy JS, not yet typed
						balance: search,
					},
					{
						// @ts-expect-error typing debt: legacy JS, not yet typed
						usage: search,
					},
					{
						// @ts-expect-error typing debt: legacy JS, not yet typed
						amount: search,
					},
				];
			}
			find = {
				...find,
				$or: [...find2],
			};
		}

		let features = new APIfeatures(
			WalletHistory.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query
			.populate("transaction")
			.populate("user", "firstName lastName email telephone");

		let totalData = await WalletHistory.find(find);

		let paginate = pagination(
			totalData?.length,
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

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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

		let find: any = { domain: req?.userDomain, action: { $nin: ["approved"] } };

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

		if (type) {
			find = { ...find, type };
		}

		if (search) {
			let searchUsers = await UserModel.find({
					$or: [
						{
							firstName: { $regex: search, $options: "i" },
						},
						{
							lastName: { $regex: search, $options: "i" },
						},
						{ email: { $regex: search, $options: "i" } },
						{ telephone: { $regex: search, $options: "i" } },
					],
				}),
				users = [];

			for (let i = 0; i < searchUsers.length; i++) {
				users?.push(searchUsers?.[i]?._id);
			}

			let find2 = [];
			if (!isNaN(search)) {
				find2 = [
					...find2,
					{
						amount: search,
					},
				];
			}
			if (searchUsers?.length > 0) find2 = [...find2, { user: { $in: users } }];
			find = {
				...find,
				$or: [...find2],
			};
		}

		let features = new APIfeatures(
			PendingHistoryModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query
			.populate("user", "avatar lastName firstName email telephone")
			.populate("wallet wallet2")
			.populate({
				path: "wallet2",
				populate: {
					path: "user",
					select: "avatar lastName firstName email telephone",
				},
			});

		let totalData = await PendingHistoryModel.find(find);

		let paginate = pagination(
			totalData?.length,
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

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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

		let { id } = req?.params,
			{ decline } = req?.query;

		let checkId = isValidObjectId(id);

		if (!checkId) return ErrorResponse(res, 400, "Invalid update id", "id");

		let findPender = await PendingHistoryModel.findById(id);
		if (!findPender)
			return ErrorResponse(res, 404, "Pending history not found", "id");

		if (!findPender?.statusText?.toLowerCase()?.includes("success"))
			return ErrorResponse(
				res,
				400,
				"Pending history transaction initially not successful",
				"id"
			);

		if (findPender?.action === "approved")
			return ErrorResponse(
				res,
				400,
				"Wallet pending history already approved",
				"action"
			);
		if (findPender?.action === "declined")
			return ErrorResponse(
				res,
				400,
				"Wallet pending history already declined",
				"action"
			);

		if (decline)
			if (findPender?.type !== "transfer") {
				return ErrorResponse(
					res,
					400,
					"Decline is only available for Wallet to wallet pending history",
					"decline"
				);
			}

		let findWallet;
		if (findPender?.type === "virtual") {
			findWallet = await WalletHistory?.findOne({
				"data.transactionReference": findPender?.data?.transactionReference,
			});
		}
		if (findPender?.type === "card") {
			findWallet = await WalletHistory?.findOne(
				findPender?.provider === "flutterwave"
					? {
							"data.flw_ref": findPender?.data?.flw_ref,
						}
					: {
							"data.reference": findPender?.data?.reference,
						}
			);
		}
		if (findPender?.type === "transfer") {
			findWallet = await WalletHistory?.find({
				_id: { $in: findPender?.data },
			});
		}

		if (findPender?.type !== "transfer") {
			if (!findWallet)
				return ErrorResponse(res, 404, "Pending history not found", "id");

			if (findWallet?.statusText?.toLowerCase()?.includes("funded"))
				return ErrorResponse(
					res,
					404,
					"Pending history already approved",
					"id"
				);

			let walletId = await WalletModel.findOne({ user: findWallet?.user });

			await WalletHistory?.findByIdAndUpdate(
				findWallet?._id,
				{
					status: true,
					statusText: "funded",
				},
				{ new: true }
			);

			await WalletModel.findOneAndUpdate(
				{ user: findPender?.user },
				{
					available: Number(walletId?.available) + Number(findPender?.amount),
				},
				{ new: true }
			);
		}

		if (findPender?.type === "transfer") {
			if (findWallet?.length === 0)
				return ErrorResponse(res, 404, "Pending history not found", "id");

			if (findWallet?.[0]?.statusText?.toLowerCase()?.includes("funded"))
				return ErrorResponse(
					res,
					400,
					"Pending history already approved",
					"id"
				);
			if (findWallet?.[0]?.statusText?.toLowerCase()?.includes("reject"))
				return ErrorResponse(
					res,
					400,
					"Pending history already rejected",
					"id"
				);

			let findWallety = await WalletModel.findOne({
				user: findPender?.user,
			}).populate("user", "lastName firstName");

			if (Number(findWallety?.available) <= Number(findPender?.amount))
				return ErrorResponse(
					res,
					400,
					`${findWallety?.user?.lastName} ${
						findWallety?.user?.firstName
					} has insuffient wallet balance to proceed with the approval, wallet balance: NGN ${numberWithCommas(
						Number(findWallety?.available).toFixed(2)
					)} at the moment`,
					"available"
				);

			for (let i = 0; i < findWallet.length; i++) {
				let walletId = await WalletModel.findOne({
					user: findWallet?.[i]?.user,
				});
				if (!decline) {
					if (
						findPender?.user?.toString() === findWallet?.[i]?.user?.toString()
					) {
						console.log({ walletId }, "user");
						await WalletModel.findOneAndUpdate(
							{ user: findWallet?.[i]?.user },
							{
								available:
									Number(walletId?.available) - Number(findPender?.amount),
							},
							{ new: true }
						);
					} else {
						console.log({ walletId }, "end-user");
						await WalletModel.findOneAndUpdate(
							{ user: findWallet?.[i]?.user },
							{
								available:
									Number(walletId?.available) + Number(findPender?.amount),
							},
							{ new: true }
						);
					}
				}
				await WalletHistory?.findByIdAndUpdate(
					findWallet?.[i]?._id,
					{
						status: true,
						statusText: decline ? "rejected" : "funded",
					},
					{ new: true }
				);
			}
		}

		await PendingHistoryModel.findByIdAndUpdate(
			findPender?._id,
			{ action: decline ? "declined" : "approved" },
			{ new: true }
		);

		let updateValue = await PendingHistoryModel.findById(id)
			.populate("user", "avatar lastName firstName email telephone")
			.populate("wallet wallet2")
			.populate({
				path: "wallet2",
				populate: {
					path: "user",
					select: "avatar lastName firstName email telephone",
				},
			});

		res.json({
			msg: `Pending ${findPender?.type} ${findPender?.provider} history updated successfully`,
			data: updateValue,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const fundWallet = async (req: ApiRequest, res: ApiResponse) => {
	try {
		var usecase = await UseCaseModel.find();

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
		console.log({ paystack: req?.body });
		let dataRes: any = {};

		try {
			var res1 = await axios.get(`/transaction/verify/${reference}`, {
				baseURL: "https://api.paystack.co",
				headers: { Authorization: `Bearer ${billerKey}` },
			});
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

		// console.log({ dataRes });

		if (dataRes?.status === "success") {
			var walletId = await WalletModel.findOne({ user: req?.user?._id });
			// set once the wallet balance has really been credited, so the catch below can undo exactly that
			var walletCredited = false;

			try {
				let today = moment(moment().subtract(24, "hours"));
				let date = today.toISOString();
				var wallet_item_id = await getSerialNo(res, WalletHistory, `WH|W`, {
					user: req?.user?._id,
					title: "wallet",
					createdAt: {
						$gte: date,
					},
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}
			let checkRef = `${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|W`
					?.split("|")
					?.join(""),
				refDate = reference?.split(checkRef)?.[1],
				refDate2 = refDate?.indexOf(moment()?.format("YYYY")),
				refDate3 = refDate?.slice(0, refDate2),
				refDate4 = refDate?.slice(refDate2),
				newCheckRef = `${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|W|${refDate3}|${refDate4}`;

			var newWallet = new WalletHistory({
				user: req?.user?._id,
				prevBalance: walletId?.available,
				balance:
					walletId?.available +
					Number(Number(dataRes?.amount / 100) - Number(dataRes?.fees / 100)),
				type: "credit",
				deviceProperties: req?.deviceInfo,
				title: "wallet",
				usage: "wallet",
				description: "User funded wallet through card payment(paystack)",
				data: dataRes,
				amount: Number(
					Number(dataRes?.amount / 100) - Number(dataRes?.fees / 100)
				),
				item_id: reference?.includes(checkRef) ? newCheckRef : wallet_item_id,
				status: usecase?.[0]?.autoFund !== "enable" ? false : true,
				statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
			});
			await newWallet?.save();
			if (usecase?.[0]?.autoFund === "enable") {
				await WalletModel.findOneAndUpdate(
					{ user: req?.user?._id },
					{
						available:
							Number(walletId?.available) +
							Number(
								Number(dataRes?.amount / 100) - Number(dataRes?.fees / 100)
							),
					},
					{ new: true }
				);
				walletCredited = true;
			}
			await referralSystem(
				req,
				res,
				usecase,
				dataRes?.amount / 100 - dataRes?.fees / 100,
				"paystack",
				"wallet"
			);
		}
		console.log({
			msg: `Your wallet funding ${
				dataRes?.gateway_response ? dataRes?.gateway_response : dataRes?.status
			}`,
			data: newWallet ? newWallet : dataRes,
			status: dataRes?.gateway_response
				? dataRes?.gateway_response
				: dataRes?.status,
		});

		let dd: any = {
			data: dataRes,
			user: req?.user?._id,
			amount: Number(dataRes?.amount / 100),
			statusText: dataRes?.status,
			type: "card",
			action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
			provider: "paystack",
		};
		var pender = new PendingHistoryModel(
			dataRes?.status === "success" ? { ...dd, wallet: newWallet?._id } : dd
		);

		await pender?.save();

		res.json({
			msg: `Your wallet funding ${
				dataRes?.gateway_response ? dataRes?.gateway_response : dataRes?.status
			}`,
			data: newWallet ? newWallet : dataRes,
			status: dataRes?.gateway_response
				? dataRes?.gateway_response
				: dataRes?.status,
		});
	} catch (error) {
		if (newWallet) {
			await WalletHistory.findByIdAndDelete(newWallet?._id);
			// The balance is only credited when autoFund is enabled (the history is then "funded"); undo exactly that
			// credit, atomically. The legacy code did this for the OPPOSITE case (autoFund off, nothing credited) and
			// used a variable that was out of scope (ISS-0008).
			if (walletCredited) {
				await WalletModel.findOneAndUpdate(
					{ user: req?.user?._id },
					{ $inc: { available: -Number(newWallet?.amount) } },
					{ new: true }
				);
			}
		}
		if (pender) await PendingHistoryModel.findByIdAndDelete(pender?._id);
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
		var usecase = await UseCaseModel.find();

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
					baseURL: "https://api.paystack.co",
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

		if (dataRes?.status === "success") {
			var walletId = await WalletModel.findOne({ user: req?.user?._id });
			console.log({ walletId });
			try {
				let today = moment(moment().subtract(24, "hours"));
				let date = today.toISOString();
				var wallet_item_id = await getSerialNo(
					res,
					WalletHistory,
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
			var newWallet = new WalletHistory({
				user: req?.user?._id,
				prevBalance: Number(walletId?.available),
				balance:
					Number(walletId?.available) +
					Number(Number(dataRes?.amount / 100) - Number(dataRes?.fees / 100)),
				deviceProperties: req?.deviceInfo,
				type: "credit",
				title: "wallet",
				usage: "wallet",
				description: "User funded wallet through card payment(paystack)",
				data: dataRes,
				amount: Number(
					Number(dataRes?.amount / 100) - Number(dataRes?.fees / 100)
				),
				item_id: wallet_item_id,
				status: usecase?.[0]?.autoFund !== "enable" ? false : true,
				statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
			});
			await newWallet?.save();
			if (usecase?.[0]?.autoFund === "enable") {
				await WalletModel.findOneAndUpdate(
					{ user: req?.user?._id },
					{
						available:
							Number(walletId?.available) +
							Number(
								Number(dataRes?.amount / 100) - Number(dataRes?.fees / 100)
							),
					},
					{ new: true }
				);
			}
		}
		let dd: any = {
			data: dataRes,
			statusText: dataRes?.status,
			type: "card",
			action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
			provider: "paystack",
		};
		await PendingHistoryModel.findOneAndUpdate(
			{ "data.reference": reference, user: req?.user?._id },
			dataRes?.status === "success" ? { ...dd, wallet: newWallet?._id } : dd,
			{ new: true }
		);
		console.log({
			msg: `Your wallet funding ${
				dataRes?.gateway_response ? dataRes?.gateway_response : dataRes?.status
			}`,
			data: newWallet ? newWallet : dataRes,
			status: dataRes?.gateway_response
				? dataRes?.gateway_response
				: dataRes?.status,
		});

		res.json({
			msg: `Your wallet funding ${
				dataRes?.gateway_response ? dataRes?.gateway_response : dataRes?.status
			}`,
			data: newWallet ? newWallet : dataRes,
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
		var { amount, user, description, title, category } = req?.body,
			completedUser = [],
			users = [];

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		if (user) {
			let checkId = isValidObjectId(user);

			if (!checkId) return ErrorResponse(res, 404, "User not found", "user");
			let findUser = await UserModel.findById(user);
			if (!findUser) return ErrorResponse(res, 404, "User not found");
			users = [findUser];
		} else if (category) {
			let CategoryArr = ["agent", "user", "reseller", "topuser"];

			if (!CategoryArr?.includes(category))
				return ErrorResponse(res, 404, "Invalid user category", null, [
					{
						msg: "Invalid user category",
						param: "category",
						suggestions: CategoryArr,
					},
				]);
			users = await UserModel.find({ privilege: category });
		} else users = await UserModel.find();

		for (let i = 0; i < users.length; i++) {
			var findWallet = await WalletModel.findOne({ user: users?.[i]?._id });

			try {
				let today = moment(moment().subtract(24, "hours"));
				let date = today.toISOString();
				var wallet_item_id = await getSerialNo(
					res,
					WalletHistory,
					`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
						?.split(" ")
						?.join("|")}|WH|B`,
					{
						user: users?.[i]?._id,
						title: "bonus",
						createdAt: {
							$gte: date,
						},
					}
				);
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}

			var newWallet = new WalletHistory({
				user: users?.[i]?._id,
				prevBalance:
					req?.userDomain === "test"
						? findWallet?.test_bonus
						: findWallet?.bonus,
				balance:
					req?.userDomain === "test"
						? findWallet?.test_bonus
						: findWallet?.bonus + Number(amount),
				type: "credit",
				deviceProperties: req?.deviceInfo,
				title: "bonus",
				usage: title ? title : "bonus",
				description: description ? description : "Agent bonus to users",
				amount,
				item_id: wallet_item_id,
				domain: req?.userDomain,
				channel: req?.userAuth,
			});
			await newWallet?.save();
			let update =
				req?.userDomain === "test"
					? { test_bonus: findWallet?.test_bonus + Number(amount) }
					: { bonus: findWallet?.bonus + Number(amount) };
			await WalletModel.findOneAndUpdate({ user: users?.[i]?._id }, update);

			completedUser?.push({
				user: users?.[i]?._id?.toString(),
				history: newWallet?._id,
			});
		}

		let newBonus = new BonusModel({
			title,
			amount,
			recipients: users,
			description,
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			category: user ? "single" : category ? category : "all",
			domain: req?.userDomain,
		});
		await newBonus.save();
		res.json({
			msg: `NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} bonus given successfully`,
			data: newBonus,
		});
	} catch (error) {
		if (completedUser?.length > 0) {
			for (let i = 0; i < completedUser.length; i++) {
				var findWallet = await WalletModel.findOne({
					user: completedUser?.[i]?.user,
				});

				await WalletHistory.findOneAndDelete({
					user: completedUser?.[i]?.user,
					_id: completedUser?.[i]?.history,
				});
				let update =
					req?.userDomain === "test"
						? { test_bonus: findWallet?.test_bonus - Number(amount) }
						: { bonus: findWallet?.bonus - Number(amount) };
				await WalletModel.findOneAndUpdate(
					{ user: completedUser?.[i]?.user },
					update
				);
			}
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const moveBonus = async (req: ApiRequest, res: ApiResponse) => {
	try {
		// let usecase = await UseCaseModel.find();

		// if (usecase?.[0]?.fundWallet !== "enable")
		// 	return ErrorResponse(
		// 		res,
		// 		400,
		// 		"This service is currently not available, please try again later",
		// 		"fundWallet"
		// 	);
		var findWallet = await WalletModel.findOne({ user: req?.user?._id });

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		if (findWallet?.bonus === 0)
			return ErrorResponse(res, 400, "You do not have any bonus available");

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id = await getSerialNo(
				res,
				WalletHistory,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|B`,
				{
					user: req?.user?._id,
					title: "bonus",
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		var newWallet = new WalletHistory({
			user: req?.user?._id,
			prevBalance: findWallet?.bonus,
			balance: 0,
			type: "debit",
			title: "bonus",
			usage: "bonus",
			deviceProperties: req?.deviceInfo,
			description: "Moved bonus to available amount",
			amount: findWallet?.bonus,
			item_id: wallet_item_id,
		});
		await newWallet?.save();

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id2 = await getSerialNo(
				res,
				WalletHistory,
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

		var newWallet2 = new WalletHistory({
			user: req?.user?._id,
			prevBalance: findWallet?.available,
			balance: findWallet?.available + Number(findWallet?.bonus),
			type: "credit",
			title: "wallet",
			deviceProperties: req?.deviceInfo,
			usage: "fund",
			description: "Moved bonus to available amount",
			amount: findWallet?.bonus,
			item_id: wallet_item_id2,
		});
		await newWallet2?.save();

		await WalletModel.findOneAndUpdate(
			{ user: req?.user?._id },
			{ available: findWallet?.available + Number(findWallet?.bonus), bonus: 0 }
		);

		res.json({ msg: "Bonus moved successfully" });
	} catch (error) {
		if (newWallet) await WalletHistory.findByIdAndDelete(newWallet?._id);
		if (newWallet2) {
			await WalletHistory.findByIdAndDelete(newWallet2?._id);
			await WalletModel.findOneAndUpdate(
				{ user: req?.user?._id },
				{
					available: findWallet?.available - Number(findWallet?.bonus),
					bonus: findWallet?.bonus,
				}
			);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const moveReferral = async (req: ApiRequest, res: ApiResponse) => {
	try {
		// let usecase = await UseCaseModel.find();

		// if (usecase?.[0]?.fundWallet !== "enable")
		// 	return ErrorResponse(
		// 		res,
		// 		400,
		// 		"This service is currently not available, please try again later",
		// 		"fundWallet"
		// 	);
		var findWallet = await WalletModel.findOne({ user: req?.user?._id });

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		if (findWallet?.referral === 0)
			return ErrorResponse(res, 400, "You do not have any referral available");

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id = await getSerialNo(
				res,
				WalletHistory,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|R`,
				{
					user: req?.user?._id,
					title: "referral",
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		var newWallet = new WalletHistory({
			user: req?.user?._id,
			prevBalance: findWallet?.referral,
			balance: 0,
			deviceProperties: req?.deviceInfo,
			type: "debit",
			title: "referral",
			usage: "referral",
			description: "Moved referral to available amount",
			amount: findWallet?.referral,
			item_id: wallet_item_id,
		});
		await newWallet?.save();

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id2 = await getSerialNo(
				res,
				WalletHistory,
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

		var newWallet2 = new WalletHistory({
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			prevBalance: findWallet?.available,
			balance: findWallet?.available + Number(findWallet?.referral),
			type: "credit",
			title: "wallet",
			usage: "fund",
			description: "Moved referral to available amount",
			amount: findWallet?.referral,
			item_id: wallet_item_id2,
		});
		await newWallet2?.save();

		await WalletModel.findOneAndUpdate(
			{ user: req?.user?._id },
			{
				available: findWallet?.available + Number(findWallet?.referral),
				referral: 0,
			}
		);

		res.json({ msg: "Referral moved successfully" });
	} catch (error) {
		if (newWallet) await WalletHistory.findByIdAndDelete(newWallet?._id);
		if (newWallet2) {
			await WalletHistory.findByIdAndDelete(newWallet2?._id);
			await WalletModel.findOneAndUpdate(
				{ user: req?.user?._id },
				{
					available: findWallet?.available - Number(findWallet?.referral),
					referral: findWallet?.referral,
				}
			);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const moveCommission = async (req: ApiRequest, res: ApiResponse) => {
	try {
		// let usecase = await UseCaseModel.find();

		// if (usecase?.[0]?.fundWallet !== "enable")
		// 	return ErrorResponse(
		// 		res,
		// 		400,
		// 		"This service is currently not available, please try again later",
		// 		"fundWallet"
		// 	);
		var findWallet = await WalletModel.findOne({ user: req?.user?._id });

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);

		if (findWallet?.commission === 0)
			return ErrorResponse(
				res,
				400,
				"You do not have any commission available"
			);

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id = await getSerialNo(
				res,
				WalletHistory,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|C`,
				{
					user: req?.user?._id,
					title: "commission",
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		var newWallet = new WalletHistory({
			user: req?.user?._id,
			prevBalance: findWallet?.commission,
			balance: 0,
			type: "debit",
			deviceProperties: req?.deviceInfo,
			title: "commission",
			usage: "commission",
			description: "Moved commission to available amount",
			amount: findWallet?.commission,
			item_id: wallet_item_id,
		});
		await newWallet?.save();

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id2 = await getSerialNo(
				res,
				WalletHistory,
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

		var newWallet2 = new WalletHistory({
			user: req?.user?._id,
			prevBalance: findWallet?.available,
			deviceProperties: req?.deviceInfo,
			balance: findWallet?.available + Number(findWallet?.commission),
			type: "credit",
			title: "wallet",
			usage: "fund",
			description: "Moved commission to available amount",
			amount: findWallet?.commission,
			item_id: wallet_item_id2,
		});
		await newWallet2?.save();

		await WalletModel.findOneAndUpdate(
			{ user: req?.user?._id },
			{
				available: findWallet?.available + Number(findWallet?.commission),
				commission: 0,
			}
		);

		res.json({ msg: "Commission moved successfully" });
	} catch (error) {
		if (newWallet) await WalletHistory.findByIdAndDelete(newWallet?._id);
		if (newWallet2) {
			await WalletHistory.findByIdAndDelete(newWallet2?._id);
			await WalletModel.findOneAndUpdate(
				{ user: req?.user?._id },
				{
					available: findWallet?.available - Number(findWallet?.commission),
					commission: findWallet?.commission,
				}
			);
		}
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
		var { amount, user, type } = req?.body;

		let typeArr = ["wallet", "email", "telephone"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 400, "ID type not", "type", [
				{
					msg: "ID type not valid",
					param: "type",
					suggestions: typeArr,
				},
			]);

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		let findUser;
		if (type !== "wallet") {
			findUser = await UserModel.findOne(
				type === "email" ? { email: user } : { telephone: user }
			);

			if (!findUser) return ErrorResponse(res, 404, "User not found", "user");
		} else {
			let findUse = await WalletModel.findOne({ wallet_id: user });

			if (!findUse)
				return ErrorResponse(res, 404, "User wallet ID not found", "user");

			findUser = await UserModel?.findById(findUse?.user);
		}

		var findWallet = await WalletModel.findOne(
			type === "wallet" ? { wallet_id: user } : { user: findUser?._id }
		);

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id = await getSerialNo(
				res,
				WalletHistory,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|W`,
				{
					user: findUser?._id,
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

		var newWallet = new WalletHistory({
			user: findWallet?.user,
			prevBalance:
				req?.userDomain === "test"
					? findWallet?.test_available
					: findWallet?.available,
			balance:
				req?.userDomain === "test"
					? findWallet?.test_available
					: Number(findWallet?.available) + Number(amount),
			type: "credit",
			deviceProperties: req?.deviceInfo,
			description: "Manual wallet funding by the agent",
			amount,
			case: "manual",
			domain: req?.userDomain,
			channel: req?.userAuth,
			item_id: wallet_item_id,
			data: req?.body,
		});
		await newWallet?.save();

		let pender = new PendingHistoryModel({
			data: req?.body,
			user: findWallet?.user,
			amount: Number(amount),
			statusText: "successful",
			status: true,
			type: "manual",
			action: "approved",
			wallet: newWallet,
			provider: "manual",
		});

		await pender?.save();

		let update =
			req?.userDomain === "test"
				? {
						test_available: Number(findWallet?.test_available) + Number(amount),
					}
				: { available: Number(findWallet?.available) + Number(amount) };
		await WalletModel.findOneAndUpdate({ user: findWallet?.user }, update);

		res.json({
			msg: `${findUser?.lastName} ${
				findUser?.firstName
			} wallet funded with NGN ${numberWithCommas(Number(amount).toFixed(2))}`,
			data: newWallet,
		});
	} catch (error) {
		if (newWallet) {
			await WalletHistory.findByIdAndDelete(newWallet?._id);
			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(findWallet?.test_available) - Number(amount),
						}
					: { available: Number(findWallet?.available) - Number(amount) };
			await WalletModel.findOneAndUpdate({ user: findWallet?.user }, update);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const transferFund = async (req: ApiRequest, res: ApiResponse) => {
	try {
		var usecase = await UseCaseModel.find();

		if (usecase?.[0]?.transferFund !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"transferFund"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		var { amount, user, type, pin } = req?.body;

		let typeArr = ["wallet", "email", "telephone"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 400, "ID type not", "type", [
				{
					msg: "ID type not valid",
					param: "type",
					suggestions: typeArr,
				},
			]);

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
		if (usecase?.[0]?.cardFundingMax < Number(amount))
			return ErrorResponse(
				res,
				400,
				`Maximum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.cardFundingMax).toFixed(2)
				)}`,
				"cardFundingMax"
			);

		let findUser;
		if (type !== "wallet") {
			findUser = await UserModel.findOne(
				type === "email" ? { email: user } : { telephone: user }
			);

			if (!findUser) return ErrorResponse(res, 404, "User not found", "user");
		} else {
			let findUse = await WalletModel.findOne({ wallet_id: user });

			if (!findUse)
				return ErrorResponse(res, 404, "User wallet ID not found", "user");

			findUser = await UserModel?.findById(findUse?.user);
		}

		if (findUser?._id?.toString() === req?.user?._id?.toString())
			return ErrorResponse(
				res,
				404,
				"Request denied, you cannot transfer to yourself",
				"user"
			);

		var findWallet2 = await WalletModel.findOne(
			type === "wallet" ? { wallet_id: user } : { user: findUser?._id }
		);

		var findWallet = await WalletModel.findOne({ user: req?.user?._id });

		if (req?.userAuth !== "api") {
			if (findWallet?.wallet_pin) {
				if (!pin)
					return ErrorResponse(
						res,
						400,
						"Wallet transaction pin required",
						"wallet_pin"
					);
				let isMatch = await bcrypt.compare(pin, findWallet?.wallet_pin);
				if (!isMatch)
					return ErrorResponse(res, 400, "Invalid wallet pin", "wallet_pin");
			}
		}

		if (req?.userDomain === "test") {
			if (findWallet?.test_available === 0)
				return ErrorResponse(res, 400, "Insuffient wallet balance");
			if (findWallet?.test_available <= Number(amount))
				return ErrorResponse(res, 400, "Insuffient wallet balance");
		} else {
			if (findWallet?.available === 0)
				return ErrorResponse(res, 400, "Insuffient wallet balance");
			if (findWallet?.available <= Number(amount))
				return ErrorResponse(res, 400, "Insuffient wallet balance");
		}

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id = await getSerialNo(
				res,
				WalletHistory,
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

		var newWallet = new WalletHistory({
			user: req?.user?._id,
			prevBalance:
				req?.userDomain === "test"
					? Number(findWallet?.test_available)
					: Number(findWallet?.available),
			balance:
				req?.userDomain === "test"
					? Number(findWallet?.test_available)
					: Number(findWallet?.available) - Number(amount),
			type: "debit",
			description: `Fund transfer to ${findUser?.lastName} ${findUser?.firstName}`,
			item_id: wallet_item_id,
			deviceProperties: req?.deviceInfo,
			amount,
			domain: req?.userDomain,
			channel: req?.userAuth,
			data: req?.body,
			status: usecase?.[0]?.autoFund !== "enable" ? false : true,
			statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
		});
		await newWallet?.save();

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id2 = await getSerialNo(
				res,
				WalletHistory,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|W`,
				{
					user: findWallet2?.user,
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

		var newWallet2 = new WalletHistory({
			deviceProperties: req?.deviceInfo,
			user: findWallet2?.user,
			prevBalance:
				req?.userDomain === "test"
					? findWallet2?.test_available
					: Number(findWallet2?.available),
			balance:
				req?.userDomain === "test"
					? findWallet2?.test_available
					: Number(findWallet2?.available) + Number(amount),
			type: "credit",
			description: `Fund transfer by ${req?.user?.lastName} ${req?.user?.firstName}`,
			amount,
			item_id: wallet_item_id2,
			domain: req?.userDomain,
			channel: req?.userAuth,
			status: usecase?.[0]?.autoFund !== "enable" ? false : true,
			statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
			data: req?.body,
		});
		await newWallet2?.save();
		console.log({ usecase: usecase?.[0] }, "hi 2");

		var pender = new PendingHistoryModel({
			data: [newWallet?._id, newWallet2?._id],
			user: req?.user?._id,
			amount: Number(amount),
			statusText: "successful",
			status: true,
			type: "transfer",
			action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
			wallet: newWallet?._id,
			wallet2: newWallet2?._id,
			provider: "wallet",
		});

		await pender?.save();

		if (usecase?.[0]?.autoFund === "enable") {
			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(findWallet2?.test_available) + Number(amount),
						}
					: { available: Number(findWallet2?.available) + Number(amount) };
			await WalletModel.findOneAndUpdate({ user: findWallet2?.user }, update);
			let update2 =
				req?.userDomain === "test"
					? {
							test_available:
								Number(findWallet?.test_available) - Number(amount),
						}
					: { available: Number(findWallet?.available) - Number(amount) };
			await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update2);
		}

		res.json({
			msg: `${findUser?.lastName} ${findUser?.firstName} wallet ${
				usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded"
			} with NGN ${numberWithCommas(Number(amount).toFixed(2))}`,
			data: newWallet,
		});
	} catch (error) {
		if (newWallet) await WalletHistory.findByIdAndDelete(newWallet?._id);
		if (newWallet2) await WalletHistory.findByIdAndDelete(newWallet2?._id);
		if (pender) {
			await PendingHistoryModel.findByIdAndDelete(pender?._id);
			if (usecase?.[0]?.autoFund === "enable") {
				let update =
					req?.userDomain === "test"
						? {
								test_available:
									Number(findWallet2?.test_available) - Number(amount),
							}
						: { available: Number(findWallet2?.available) - Number(amount) };
				await WalletModel.findOneAndUpdate({ user: findWallet2?.user }, update);
				let update2 =
					req?.userDomain === "test"
						? {
								test_available:
									Number(findWallet?.test_available) + Number(amount),
							}
						: { available: Number(findWallet?.available) + Number(amount) };
				await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update2);
			}
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getWalletBalance = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let wallet = await WalletModel.findOne({ user: req?.user?._id });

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
					: { ...wallet?._doc, wallet_pin: wallet?.wallet_pin ? true : false },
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
		let wallet = await WalletModel.findOne({ user: req?.user?._id });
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
						await WalletModel.findByIdAndUpdate(wallet?._id, {
							monnifyAccount: resMon?.data?.responseBody,
						});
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

		let getHistory = await WalletHistory?.find({
			type: "debit",
			title: "wallet",
			user: req?.user?._id,
			domain: req?.userDomain,
			usage: { $nin: ["wallet"] },
		});
		let getHistoryCommission = await WalletHistory?.find({
			type: "credit",
			title: "commission",
			user: req?.user?._id,
			domain: req?.userDomain,
		});
		let getHistoryWallet = await WalletHistory?.find({
			type: "credit",
			title: "wallet",
			user: req?.user?._id,
			domain: req?.userDomain,
		});
		let getHistoryBonus = await WalletHistory?.find({
			type: "credit",
			title: "bonus",
			user: req?.user?._id,
			domain: req?.userDomain,
		});
		let purchase = getHistory?.reduce((ac, i) => (ac += i?.amount), 0);
		// console.log({ getHistory, purchase });
		let commissionTotal = getHistoryCommission?.reduce(
			(ac, i) => (ac += i?.amount),
			0
		);
		let walletTotal = getHistoryWallet?.reduce((ac, i) => (ac += i?.amount), 0);
		let bonusTotal = getHistoryBonus?.reduce((ac, i) => (ac += i?.amount), 0);
		let nFind = [
				{
					$group: {
						_id: {
							month: { $month: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$amount" },
						count: { $sum: 1 },
					},
				},
			],
			mFind: any = {
				$match: {
					user: (mongoose.Types.ObjectId as any)(req?.user._id),
					domain: req?.userDomain,
					status: true,
					code: 200,
				},
			},
			lFind: any = {
				$match: {
					domain: req?.userDomain,
					status: true,
					code: 200,
				},
			},
			find1 =
				req?.user?.privilege === "agent"
					? [lFind, ...nFind]
					: [mFind, ...nFind],
			find1F = [mFind, ...nFind];

		let nFind2 = [
				{
					$group: {
						_id: {
							day: { $dayOfYear: { date: "$createdAt", timezone: "+01" } },
							month: { $month: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$amount" },
						count: { $sum: 1 },
					},
				},
			],
			find2 =
				req?.user?.privilege === "agent"
					? [lFind, ...nFind2]
					: [mFind, ...nFind2],
			find2F = [mFind, ...nFind2];

		let dash1 = await TransactionModel.aggregate(find1);
		let dash2 = await TransactionModel.aggregate(find2);
		let dash3 = await TransactionModel.aggregate(find1F);
		let dash4 = await TransactionModel.aggregate(find2F);

		let today = moment();
		let date = today.startOf("day").subtract(1, "hour").toISOString(),
			todayCount = await TransactionModel.find(
				req?.user?.isAdmin
					? {
							domain: req?.userDomain,
							status: true,
							createdAt: {
								$gte: date,
							},
							code: 200,
						}
					: {
							domain: req?.userDomain,
							status: true,
							user: req?.user?._id,
							createdAt: {
								$gte: date,
							},
							code: 200,
						}
			);

		let main: any = {
			msg: "Wallet details successfully retrieved",
			data: {
				...wallet?._doc,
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
					dayCount: todayCount?.length,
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

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 10
		);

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
		let nFind = [
				{
					$group: {
						_id: {
							month: { $month: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$amount" },
						count: { $sum: 1 },
					},
				},
			],
			mFind: any = {
				$match: {
					user: (mongoose.Types.ObjectId as any)(req?.user._id),
					domain: req?.userDomain,
					status: true,
					code: 200,
				},
			},
			lFind: any = {
				$match: {
					domain: req?.userDomain,
					status: true,
					code: 200,
				},
			},
			find1 =
				req?.user?.privilege === "agent"
					? [lFind, ...nFind]
					: [mFind, ...nFind],
			find1F = [mFind, ...nFind];

		let nFind2 = [
				{
					$group: {
						_id: {
							day: { $dayOfYear: { date: "$createdAt", timezone: "+01" } },
							month: { $month: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$amount" },
						count: { $sum: 1 },
					},
				},
			],
			find2 =
				req?.user?.privilege === "agent"
					? [lFind, ...nFind2]
					: [mFind, ...nFind2],
			find2F = [mFind, ...nFind2];

		let dash1 = await TransactionModel.aggregate(find1);
		let dash2 = await TransactionModel.aggregate(find2);
		let dash3 = await TransactionModel.aggregate(find1F);
		let dash4 = await TransactionModel.aggregate(find2F);

		let today = moment();
		let date = today.startOf("day").subtract(1, "hour").toISOString(),
			todayCount = await TransactionModel.find(
				req?.user?.isAdmin
					? {
							domain: req?.userDomain,
							status: true,
							createdAt: {
								$gte: date,
							},
							code: 200,
						}
					: {
							domain: req?.userDomain,
							status: true,
							user: req?.user?._id,
							createdAt: {
								$gte: date,
							},
							code: 200,
						}
			);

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
				dayCount: todayCount?.length,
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

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 10
		);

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

// 				var walletId = await WalletModel.findOne({ user: req?.user?._id });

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
		let cards = await CardModel.find({ user: req?.user?._id });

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

		let checkBank = await CardModel.findOne({
			user: req?.user?._id,
			_id: req?.query?.cardId,
		});

		if (checkBank) await CardModel.findByIdAndDelete(checkBank?._id);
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
				baseURL: "https://api.paystack.co",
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
					baseURL: "https://api.paystack.co",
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
					baseURL: "https://api.paystack.co",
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
			var pender = new PendingHistoryModel({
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

			await pender?.save();

			if (res3?.data?.data?.status.toLowerCase() === "success") {
				await PendingHistoryModel?.findByIdAndUpdate(
					pender?._id,
					{
						data: res3?.data?.data,
						statusText: res3?.data?.data?.status,
						status: true,
					},
					{ new: true }
				);

				var newNotification = new NotificationModel({
					user: req?.user?._id,
					recipients: [req?.user?._id],
					message: `Withdrawal ${res3?.data?.data?.status} of ${
						res3?.data?.data?.currency
					} ₦${numberWithCommas(Number(res3?.data?.data?.amount) / 100)}`,
					title: "Paystack",
					id: pender?._id,
				});
				await newNotification.save();
			}
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		res.json({ msg: res3?.data.message });
	} catch (error) {
		if (newNotification) {
			await NotificationModel.findByIdAndDelete(newNotification?._id);
		}
		if (pender) {
			await PendingHistoryModel.findByIdAndDelete(pender?._id);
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
		let find: any = { case: "manual", domain: req?.userDomain };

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

		let features = new APIfeatures(
			WalletHistory.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query.populate("transaction").populate({
			path: "user",
			select: "firstName lastName email telephone wallet",
			populate: {
				path: "wallet",
				select: "wallet_id",
			},
		});

		let totalData = await WalletHistory.find(find);

		let paginate = pagination(
			totalData?.length,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: "Wallet successfully retrieved",
			data,
			paginate,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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
		let find: any = {
			domain: req?.userDomain,
		};

		if (req?.user?.privilege === "agent") {
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 500,
			};
		}

		let features = new APIfeatures(
			BonusModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query.populate(
			"user recipients",
			"firstName lastName email telephone wallet avatar privilege isAdmin"
		);

		let totalData = await BonusModel.find(find);

		let paginate = pagination(
			totalData?.length,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: "Bonus successfully retrieved",
			data,
			paginate,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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

		var wallet = await WalletModel.findOne({ user: req?.user?._id });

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

		let user = await UserModel.findOne({ email });

		if (!user) return ErrorResponse(res, 404, "User does not exist", "email");

		var wallet = await WalletModel.findOne({ user: user?._id });

		if (wallet) return ErrorResponse(res, 404, "User wallet exist", "wallet");

		try {
			var levelCheck = 1;
			do {
				var wallet_id =
					levelCheck === 1 && telephone
						? telephone?.slice(telephone?.length - 10)
						: getUniquePasscode(10);

				var checkWalletId = await WalletModel.findOne({ wallet_id });
				levelCheck = levelCheck + 1;
			} while (checkWalletId);

			var newWallet = new WalletModel({
				user: user?._id,
				wallet_id,
			});
			await newWallet.save();
		} catch (error) {
			await WalletModel.findByIdAndDelete(newWallet?._id);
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
// 		var usecase = await UseCaseModel.find();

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
// 			var walletId = await WalletModel.findOne({ user: req?.user?._id });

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
// 		var usecase = await UseCaseModel.find();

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
// 			var walletId = await WalletModel.findOne({ user: req?.user?._id });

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
// 					Number(Number(dataRes?.amount) - Number(dataRes?.app_fee)),
// 				type: "credit",
// 				title: "wallet",
// 				usage: "wallet",
// 				description: "User funded wallet through card payment(flutterwave)",
// 				data: dataRes,
// 				amount: Number(Number(dataRes?.amount) - Number(dataRes?.app_fee)),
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
// 							Number(Number(dataRes?.amount) - Number(dataRes?.app_fee)),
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
		var usecase = await UseCaseModel.find();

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

		var { flw_ref, amount, transaction_id } = req.body;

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
		if (usecase?.[0]?.cardFundingMax < Number(amount))
			return ErrorResponse(
				res,
				400,
				`Maximum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.cardFundingMax).toFixed(2)
				)}`,
				"cardFundingMax"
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

		let findTransaction = await WalletHistory.findOne({
			"data.flw_ref": flw_ref,
		});

		if (findTransaction)
			return ErrorResponse(
				res,
				400,
				`Possible duplicate transaction, please check back later`,
				"flw_ref"
			);

		if (res1 && res1?.data?.status === "successful") {
			var walletId = await WalletModel.findOne({ user: req?.user?._id });

			try {
				let today = moment(moment().subtract(24, "hours"));
				let date = today.toISOString();
				var wallet_item_id = await getSerialNo(
					res,
					WalletHistory,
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

			var newWallet = new WalletHistory({
				user: req?.user?._id,
				prevBalance: walletId?.available,
				balance: walletId?.available + Number(res1?.data?.amount_settled),
				type: "credit",
				title: "wallet",
				usage: "wallet",
				description: `User funded wallet through card payment(flutterwave)`,
				data: res1?.data,
				amount: Number(res1?.data?.amount_settled),
				deviceProperties: req?.deviceInfo,
				item_id: res1?.data?.tx_ref?.includes(`WH|W`)
					? res1?.data?.tx_ref
					: wallet_item_id,
				status: usecase?.[0]?.autoFund !== "enable" ? false : true,
				statusText: usecase?.[0]?.autoFund !== "enable" ? "pending" : "funded",
			});
			await newWallet?.save();
			if (usecase?.[0]?.autoFund === "enable") {
				await WalletModel.findOneAndUpdate(
					{ user: req?.user?._id },
					{
						available:
							Number(walletId?.available) + Number(res1?.data?.amount_settled),
					},
					{ new: true }
				);
			}
			await referralSystem(
				req,
				res,
				usecase,
				res1?.data?.amount_settled,
				"flutterwave",
				"wallet"
			);
		}
		console.log({
			msg: `Your wallet funding ${res1?.data?.processor_response}`,
			data: newWallet,
			status: res1?.data?.status,
		});

		let dd: any = {
			data: res1?.data,
			user: req?.user?._id,
			amount: Number(res1?.data?.amount_settled),
			statusText: res1?.data?.status,
			type: res1?.data?.payment_type,
			action: usecase?.[0]?.autoFund !== "enable" ? "pending" : "approved",
			provider: "flutterwave",
		};
		var pender = new PendingHistoryModel(
			res1?.data?.status === "successful"
				? { ...dd, wallet: newWallet?._id }
				: dd
		);

		await pender?.save();

		res.json({
			msg: `Your wallet funding ${res1?.data?.processor_response}`,
			data: newWallet,
			status: res1?.data?.status,
		});
	} catch (error) {
		if (newWallet) {
			await WalletHistory.findByIdAndDelete(newWallet?._id);
			if (usecase?.[0]?.autoFund !== "enable") {
				await WalletModel.findOneAndUpdate(
					{ user: req?.user?._id },
					{
						available:
							Number(walletId?.available) - Number(res1?.data?.amount_settled),
					},
					{ new: true }
				);
			}
		}
		if (pender) await PendingHistoryModel.findByIdAndDelete(pender?._id);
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

		var wallet = await WalletModel.findOne({ user: req?.user?._id });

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

			console.log({ data: resAuth?.data });

			await WalletModel.findByIdAndUpdate(wallet?._id, {
				external_cebiz: resAuth?.data?.user?.user_wallet_id,
			});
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

		let nFind = [
				{
					$group: {
						_id: {
							month: { $month: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$amount" },
						count: { $sum: 1 },
					},
				},
			],
			nFindDaily = [
				{
					$group: {
						_id: {
							day: { $dayOfYear: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$amount" },
						count: { $sum: 1 },
					},
				},
			],
			nFindWeekly = [
				{
					$group: {
						_id: {
							week: { $week: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$amount" },
						count: { $sum: 1 },
					},
				},
			],
			mFind: any = {
				$match: {
					domain: "live",
					action: "approved",
					provider: "monnify",
				},
			},
			mFindPaystack: any = {
				$match: {
					domain: "live",
					action: "approved",
					provider: "paystack",
				},
			},
			mFindFlutterwave: any = {
				$match: {
					domain: "live",
					action: "approved",
					provider: "flutterwave",
				},
			},
			mFindBudpay: any = {
				$match: {
					domain: "live",
					action: "approved",
					provider: "budpay",
				},
			},
			mFindManual: any = {
				$match: {
					domain: "live",
					action: "approved",
					provider: "manual",
				},
			},
			find1F = [mFindFlutterwave, ...nFind],
			find2F = [mFindFlutterwave, ...nFindDaily],
			find3F = [mFindFlutterwave, ...nFindWeekly],
			find1M = [mFind, ...nFind],
			find2M = [mFind, ...nFindDaily],
			find3M = [mFind, ...nFindWeekly],
			find1P = [mFindPaystack, ...nFind],
			find2P = [mFindPaystack, ...nFindDaily],
			find3P = [mFindPaystack, ...nFindWeekly],
			find1B = [mFindBudpay, ...nFind],
			find2B = [mFindBudpay, ...nFindDaily],
			find3B = [mFindBudpay, ...nFindWeekly],
			find1I = [mFindManual, ...nFind],
			find2I = [mFindManual, ...nFindDaily],
			find3I = [mFindManual, ...nFindWeekly];

		let dash1Flutter = await PendingHistoryModel.aggregate(find1F),
			dash2Flutter = await PendingHistoryModel.aggregate(find2F),
			dash3Flutter = await PendingHistoryModel.aggregate(find3F),
			dash1Monnify = await PendingHistoryModel.aggregate(find1M),
			dash2Monnify = await PendingHistoryModel.aggregate(find2M),
			dash3Monnify = await PendingHistoryModel.aggregate(find3M),
			dash1Paystack = await PendingHistoryModel.aggregate(find1P),
			dash2Paystack = await PendingHistoryModel.aggregate(find2P),
			dash3Paystack = await PendingHistoryModel.aggregate(find3P),
			dash1Budpay = await PendingHistoryModel.aggregate(find1B),
			dash2Budpay = await PendingHistoryModel.aggregate(find2B),
			dash3Budpay = await PendingHistoryModel.aggregate(find3B),
			dash1Manual = await PendingHistoryModel.aggregate(find1I),
			dash2Manual = await PendingHistoryModel.aggregate(find2I),
			dash3Manual = await PendingHistoryModel.aggregate(find3I);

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

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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
		var { amount, user, type } = req?.body;

		let typeArr = ["wallet", "email", "telephone"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 400, "ID type not", "type", [
				{
					msg: "ID type not valid",
					param: "type",
					suggestions: typeArr,
				},
			]);

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		let findUser;
		if (type !== "wallet") {
			findUser = await UserModel.findOne(
				type === "email" ? { email: user } : { telephone: user }
			);

			if (!findUser) return ErrorResponse(res, 404, "User not found", "user");
		} else {
			let findUse = await WalletModel.findOne({ wallet_id: user });

			if (!findUse)
				return ErrorResponse(res, 404, "User wallet ID not found", "user");

			findUser = await UserModel?.findById(findUse?.user);
		}

		var findWallet = await WalletModel.findOne(
			type === "wallet" ? { wallet_id: user } : { user: findUser?._id }
		);

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			var wallet_item_id = await getSerialNo(
				res,
				WalletHistory,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|WH|W`,
				{
					user: findUser?._id,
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

		let debitWallet =
			req?.userDomain === "test"
				? findWallet?.test_available
				: findWallet?.available;

		var newWallet = new WalletHistory({
			user: findWallet?.user,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(amount),
			type: "debit",
			deviceProperties: req?.deviceInfo,
			description: "Manual wallet deduction by the agent",
			amount,
			case: "manual",
			domain: req?.userDomain,
			channel: req?.userAuth,
			item_id: wallet_item_id,
			data: req?.body,
		});
		await newWallet?.save();

		let update =
			req?.userDomain === "test"
				? {
						test_available: Number(findWallet?.test_available) - Number(amount),
					}
				: { available: Number(findWallet?.available) - Number(amount) };
		await WalletModel.findOneAndUpdate({ user: findWallet?.user }, update);

		res.json({
			msg: `${findUser?.lastName} ${
				findUser?.firstName
			} wallet debitted with NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)}`,
			data: {
				...newWallet?._doc,
				user: {
					email: findUser?.email,
					lastName: findUser?.lastName,
					firstName: findUser?.firstName,
					telephone: findUser?.telephone,
				},
			},
		});
	} catch (error) {
		if (newWallet) {
			await WalletHistory.findByIdAndDelete(newWallet?._id);
			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(findWallet?.test_available) - Number(amount),
						}
					: { available: Number(findWallet?.available) - Number(amount) };
			await WalletModel.findOneAndUpdate({ user: findWallet?.user }, update);
		}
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

		let wallet = await WalletModel.findOne({ user: req?.user?._id });
		if (!wallet) return ErrorResponse(res, 404, "Wallet not found", "wallet");
		if (req?.method?.toUpperCase() === "PUT") {
			if (!wallet?.wallet_pin)
				return ErrorResponse(
					res,
					404,
					"Wallet pin not yet set for an update",
					"wallet"
				);

			let isMatch = await bcrypt.compare(oldPin, wallet?.wallet_pin);
			if (!isMatch)
				errArr.push({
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

		await WalletModel.findByIdAndUpdate(
			wallet?._id,
			{
				wallet_pin: savedPin,
			},
			{ new: true }
		);

		let newWallet = await WalletModel.findOne({ user: req?.user?._id });

		res.json({
			msg: "Wallet pin successfully set",
			data: {
				...newWallet?._doc,
				wallet_pin: newWallet?.wallet_pin ? true : false,
			},
		});
	} catch (error) {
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
		let usecase = await UseCaseModel.find(),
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
			var wallet_item_id = await getSerialNo(
				res,
				WalletHistory,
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
		var usecase = await UseCaseModel.find();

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

		console.log({ body: req?.body });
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

		// var walletId = await WalletModel.findOne({ user: req?.user?._id });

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
		let find: any = {
			provider: provider?.toLowerCase(),
			wallet: { $exists: true },
		};

		let findType = await PendingHistoryModel.findOne({
			provider: provider?.toLowerCase(),
		});

		if (!findType)
			return ErrorResponse(
				res,
				400,
				`${provider}, Invalid provider type`,
				"provider"
			);

		if (search) {
			let searchUsers = await UserModel.find({
					$or: [
						{
							firstName: { $regex: search, $options: "i" },
						},
						{
							lastName: { $regex: search, $options: "i" },
						},
						{ email: { $regex: search, $options: "i" } },
						{ telephone: { $regex: search, $options: "i" } },
					],
				}),
				users = [];

			for (let i = 0; i < searchUsers.length; i++) {
				users?.push(searchUsers?.[i]?._id);
			}

			let find2 = [];
			if (!isNaN(search)) {
				find2 = [
					...find2,
					{
						amount: search,
					},
				];
			}
			if (searchUsers?.length > 0) find2 = [...find2, { user: { $in: users } }];
			find = {
				...find,
				$or: [...find2],
			};
		}

		let features = new APIfeatures(
			PendingHistoryModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query
			.populate(
				"user wallet",
				"avatar lastName firstName email type balance amount prevBalance item_id"
			)
			.select("-data");

		let totalData = await PendingHistoryModel.find(find);

		let paginate = pagination(
			totalData?.length,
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

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

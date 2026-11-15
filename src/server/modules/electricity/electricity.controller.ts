import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import {
	ErrorResponse,
	getUniquePasscode,
	numberWithCommas,
} from "../../lib/api-helpers";
import SettingsModel from "../../models/settings.model";
import TransactionModel from "../../models/transaction.model";
import WalletModel from "../../models/wallet.model";
import { getSerialNo } from "../data/data.controller";
import axios from "axios";
import WalletHistory from "../../models/wallet-history.model";
import UseCaseModel from "../../models/use-case.model";
import bcrypt from "bcryptjs";
import ReferralModel from "../../models/referral.model";
import moment from "moment";

export const buyElectricyPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let usecase = await UseCaseModel.find();

		if (usecase?.[0]?.electricity !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"electricity"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { type, disco, phoneNumber, amount, meterNo, pin } = req.body;

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		try {
			var res1 = await axios.get(
				`${req?.headers.host?.includes("localhost") ? "http" : "https"}://${
					req?.headers.host
				}/api/v1/direct/electricity`,
				{
					headers: {
						Authorization: req.header("Authorization"),
						InApp: req?.header("Authorization"),
					},
				}
			);
		} catch (error) {
			console.log({ errorAPI: error.response?.data, message: error?.message });
			let er = error?.response?.data?.message
				? error?.response?.data?.message
				: error?.message;
			return ErrorResponse(
				res,
				400,
				er === "Server Error" || er?.includes("getaddrinfo")
					? "Service currently unavailable, try again later"
					: er,
				"honourworld",
				error?.response?.data?.error
			);
		}

		let mainData = res1?.data?.data?.data || res1?.data?.data || res1?.data;
		let findThis = mainData?.find(item => {
			let name = item?.disco ? item?.disco?.toUpperCase() : item?.toUpperCase();
			return name?.includes(disco?.toUpperCase());
		});

		if (!findThis) return ErrorResponse(res, 400, "Electricity Plan not found");

		var wallet = await WalletModel.findOne({ user: req?.user?._id });

		if (req?.userAuth !== "api") {
			if (wallet?.wallet_pin) {
				if (!pin)
					return ErrorResponse(
						res,
						400,
						"Wallet transaction pin required",
						"wallet_pin"
					);
				let isMatch = await bcrypt.compare(pin, wallet?.wallet_pin);
				if (!isMatch)
					return ErrorResponse(res, 400, "Invalid wallet pin", "wallet_pin");
			}
		}

		if (req?.userDomain === "test") {
			if (Number(amount) > Number(wallet?.test_available))
				return ErrorResponse(res, 400, "Insuffient wallet fund", "wallet");
		}

		if (req?.userDomain === "live") {
			if (Number(amount) > Number(wallet?.available))
				return ErrorResponse(res, 400, "Insuffient wallet fund", "wallet");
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
			if (Number(amount) > Number(resCheck?.data?.data?.available))
				return ErrorResponse(
					res,
					400,
					"Your request could not be processed at this moment, please try again later",
					"provider_balance"
				);
		}

		let update1 =
			req?.userDomain === "test"
				? {
						test_available: Number(wallet?.test_available) - Number(amount),
					}
				: {
						available: Number(wallet?.available) - Number(amount),
					};

		await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update1);

		let today = moment(moment().subtract(24, "hours"));
		let date = today.toISOString();

		try {
			var item_id = await getSerialNo(
				res,
				TransactionModel,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|TN|E`,
				{
					user: req?.user?._id,
					type: "electricity",
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		let resBuy;
		if (req?.userDomain === "live") {
			try {
				resBuy = await axios.post(
					`/api/${
						process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
					}/electricity/buy`,
					{
						type,
						disco,
						phoneNumber: phoneNumber?.split(" ")?.join(""),
						amount,
						meterNo,
					},
					{
						baseURL: process?.env?.PROVIDER_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
						},
					}
				);
				console.log({
					electricity: resBuy?.data,
					amount,
					email: req?.user?.email,
				});
			} catch (error) {
				let wallet2 = await WalletModel.findOne({ user: req?.user?._id });
				let update =
					req?.userDomain === "test"
						? {
								test_available:
									Number(wallet2?.test_available) + Number(amount),
							}
						: {
								available: Number(wallet2?.available) + Number(amount),
							};

				await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update);
				let resErr = error.response?.data;
				var newTransactionFailed = new TransactionModel({
					item_id,
					transactionType: disco,
					provider: process.env.PROVIDER_API_NAME,
					deviceProperties: req?.deviceInfo,
					user: req?.user?._id,
					type: "electricity",
					properties: {
						type,
						disco,
						phoneNumber: phoneNumber?.split(" ")?.join(""),
						amount,
						meterNo,
						resData: resErr,
					},
					amount,
					domain: req?.userDomain,
					channel: req?.userAuth,
					prevBalance:
						req?.userDomain === "test"
							? wallet?.test_available
							: wallet?.available,
					balance:
						req?.userDomain === "test"
							? wallet?.test_available
							: wallet?.available,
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
					description: `${disco} ${type?.toLowerCase()} electricity purchase of NGN ${amount} for ${meterNo}`,
				});
				newTransactionFailed?.save();

				console.log(
					{ errorAPI: resErr, message: error?.message, mainErr: resErr?.error },
					"electricity"
				);

				return ErrorResponse(res, 400, null, null, null, {
					code: resErr?.code ? resErr?.code : 300,
					reference: item_id,
					error: resErr?.error,
				});
			}
		}

		if (req?.userDomain === "live")
			if (!resBuy)
				return ErrorResponse(
					res,
					400,
					"Transaction could not be completed, please try again later",
					"provider"
				);

		var debitWallet =
			req?.userDomain === "test" ? wallet?.test_available : wallet?.available;

		var newTransaction = new TransactionModel({
			item_id,
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			transactionType: disco,
			provider: process.env.PROVIDER_API_NAME,
			type: "electricity",
			properties: {
				type,
				disco,
				phoneNumber,
				amount,
				meterNo,
				resData: resBuy?.data?.data,
			},
			amount,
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
			description: `${disco} ${type?.toLowerCase()} electricity purchase of NGN ${amount} for ${meterNo}`,
			domain: req?.userDomain,
			channel: req?.userAuth,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(amount),
			code: resBuy?.data?.code ? resBuy?.data?.code : 200,
		});
		newTransaction?.save();

		try {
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

		var newHistory = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(amount),
			usage: "electricity",
			description: `${disco} electricity purchase`,
			amount,
			deviceProperties: req?.deviceInfo,
			item_id: wallet_item_id,
			domain: req?.userDomain,
			channel: req?.userAuth,
		});

		await newHistory?.save();

		let settings = await SettingsModel.find(),
			commission = 1;

		if (settings?.length > 0) {
			commission = settings?.[0]?.electricityCommission;
		}

		var returnValue = (commission / 100) * Number(amount);

		try {
			var commission_item_id = await getSerialNo(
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

		var debitComm =
			req?.userDomain === "test" ? wallet?.test_commission : wallet?.commission;

		var newHistory2 = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			prevBalance: Number(debitComm),
			balance: Number(debitComm) + Number(returnValue),
			title: "commission",
			type: "credit",
			usage: "electricity",
			description: `${disco} electricity purchase`,
			amount: returnValue,
			deviceProperties: req?.deviceInfo,
			item_id: commission_item_id,
			domain: req?.userDomain,
			channel: req?.userAuth,
		});

		await newHistory2?.save();

		let update =
			req?.userDomain === "test"
				? {
						test_commission:
							Number(wallet?.test_commission) + Number(returnValue),
					}
				: {
						commission: Number(wallet?.commission) + Number(returnValue),
					};

		await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update);

		await referralSystem(req, res, usecase, amount, newTransaction?.type);

		res.json({
			msg: `${disco} ${type?.toLowerCase()} electricty purchase NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} for ${meterNo} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: resBuy?.data?.data?.code ? resBuy?.data?.data?.code : 200,
							reference: item_id,
							description: newTransaction?.description,
							type: newTransaction?.type,
							token: resBuy?.data?.data?.token,
							unit: resBuy?.data?.data?.unit,
							message: resBuy?.data?.data?.message,
						}
					: { ...newTransaction?._doc, user: req?.user },
		});
	} catch (error) {
		if (newHistory) {
			await WalletHistory.findByIdAndDelete(newHistory?._id);
		}
		if (newTransaction)
			await TransactionModel.findByIdAndDelete(newTransaction?._id);
		if (newHistory2) {
			await WalletHistory.findByIdAndDelete(newHistory2?._id);
			let update =
				req?.userDomain === "test"
					? {
							test_available: Number(wallet?.test_available) + Number(amount),
							test_commission:
								Number(wallet?.test_commission) - Number(returnValue),
						}
					: {
							available: Number(wallet?.available) - Number(amount),
							commission: Number(wallet?.commission) + Number(returnValue),
						};
			await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const validateMeterNo = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { type, disco, meterNo } = req.body;

		type = type?.toUpperCase();
		disco = disco?.toUpperCase();

		try {
			var res1 = await axios.get(
				["spikemobile", "teetop", "honourworld"]?.includes(
					process.env.PROVIDER_API_NAME
				)
					? `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/electricity`
					: `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/direct/electricity`,
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
				}
			);
		} catch (error) {
			console.log({ errorAPI: error.response?.data });
			let er = error?.response?.data?.message
				? error?.response?.data?.message
				: error?.message;
			return ErrorResponse(
				res,
				400,
				er === "Server Error"
					? "Service currently unavailable, try again later"
					: er,
				"provider",
				error?.response?.data?.error ? error?.response?.data?.error : null
			);
		}

		let findThis = res1?.data?.data?.find(item => {
			let name = item?.disco ? item?.disco?.toUpperCase() : item?.toUpperCase();
			return name?.includes(disco?.toUpperCase());
		});

		if (!findThis) return ErrorResponse(res, 400, "Electricity Plan not found");

		try {
			var resBuy = await axios.post(
				`/api/${
					process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
				}/electricity/validate`,
				{ type, disco, meterNo },
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: {
						Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
					},
				}
			);
		} catch (error) {
			console.log({ errorAPI: error.response?.data });
			let er = error?.response?.data?.message
				? error?.response?.data?.message
				: error?.message;
			return ErrorResponse(
				res,
				400,
				er === "Server Error"
					? "Service currently unavailable, try again later"
					: er,
				"provider",
				error?.response?.data?.error ? error?.response?.data?.error : null
			);
		}

		res.json({ msg: "Validation successful", data: resBuy?.data?.data });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export let referralSystem = async (
	req,
	res,
	usecase,
	factorPrice,
	type,
	thisCase = "transaction"
) => {
	let referral = await ReferralModel.findOne({ user: req?.user?._id });
	if (referral) {
		if (
			usecase?.[0]?.referralBonus === "enable" &&
			usecase?.[0]?.referralBonusType === thisCase
		) {
			let walletUser = await WalletModel.findOne({
				user: referral?.referee,
			});
			var returnValue2 = 10;
			if (usecase?.[0]?.referralBonusFixed === "fixed")
				returnValue2 = Number(usecase?.[0]?.referralBonusValue);
			if (usecase?.[0]?.referralBonusFixed === "percentage")
				returnValue2 =
					(Number(usecase?.[0]?.referralBonusValue) / 100) *
					Number(factorPrice);
			let findExisting = await WalletHistory.find({
				"data.user": referral?.user?.toString(),
				"data.referee": referral?.referee?.toString(),
				title: "referral",
			});

			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();
			if (findExisting?.length < usecase?.[0]?.referralBonusLimit)
				if (walletUser) {
					try {
						var wallet_item_id = await getSerialNo(res, WalletHistory, "WH|R", {
							user: walletUser?.user,
							title: "referral",
							createdAt: {
								$gte: date,
							},
						});
					} catch (error) {
						console.log({ error: error.message });
						return ErrorResponse(res, 400, error.message);
					}

					var newWallet = new WalletHistory({
						user: walletUser?.user,
						prevBalance:
							req?.userDomain === "test"
								? Number(walletUser?.test_referral)
								: Number(walletUser?.referral),
						balance:
							req?.userDomain === "test"
								? Number(walletUser?.test_referral)
								: Number(walletUser?.referral) + Number(returnValue2),
						type: "credit",
						description: `Referral bonus for user ${req?.user?.lastName} ${req?.user?.firstName}`,
						item_id: wallet_item_id,
						amount: Number(returnValue2),
						domain: "live",
						channel: "auth",
						data: req?.body,
						status: true,
						statusText: "funded",
						title: "referral",
						// @ts-expect-error LEGACY BUG: duplicate key, only the last one takes effect (see docs/issues)
						data: {
							user: referral?.user?.toString(),
							referee: referral?.referee?.toString(),
							type,
							case: thisCase,
						},
					});
					await newWallet?.save();

					let update =
						req?.userDomain === "test"
							? {
									test_referral:
										Number(walletUser?.test_referral) + Number(returnValue2),
								}
							: {
									referral: Number(walletUser?.referral) + Number(returnValue2),
								};
					await WalletModel.findOneAndUpdate(
						{ user: walletUser?.user },
						update
					);
				}
		}
	}
};

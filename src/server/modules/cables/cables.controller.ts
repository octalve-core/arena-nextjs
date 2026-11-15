import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import {
	ErrorResponse,
	getUniquePasscode,
	numberWithCommas,
} from "../../lib/api-helpers";
import TransactionModel from "../../models/transaction.model";
import WalletModel from "../../models/wallet.model";
import { getSerialNo } from "../data/data.controller";
import axios from "axios";
import SettingsModel from "../../models/settings.model";
import WalletHistory from "../../models/wallet-history.model";
import UseCaseModel from "../../models/use-case.model";
import bcrypt from "bcryptjs";
import moment from "moment";

export const buyCablesPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let usecase = await UseCaseModel.find();

		if (usecase?.[0]?.cables !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"cables"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { type, smartCardNo, productsCode, packagename, amount, pin } =
			req.body;

		type === type?.toUpperCase();

		if (type?.toUpperCase() !== "STARTIMES") {
			let errArr = [];

			if (!productsCode)
				errArr.push({ msg: "Product code required", param: "productsCode" });
			if (!packagename)
				errArr.push({ msg: "Package name required", param: "packagename" });

			if (errArr?.length > 0)
				return ErrorResponse(res, 400, null, null, errArr);
		}
		if (type?.toUpperCase() === "STARTIMES") {
			if (!amount)
				return ErrorResponse(res, 400, "Amount is required", "amount");

			if (Number(amount) <= 0)
				return ErrorResponse(
					res,
					400,
					"Invalid amount, kindly double check",
					"amount"
				);
		}

		try {
			var res1 = await axios.get(
				`${req?.headers.host?.includes("localhost") ? "http" : "https"}://${
					req?.headers.host
				}/api/v1/direct/cables-packages`,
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

		let dataFind = mainData?.[type?.toLowerCase()];

		if (Array?.isArray(dataFind)) {
			var findThis = dataFind?.find(
				item => item?.name === packagename && item?.code === productsCode
			);

			if (!findThis)
				return ErrorResponse(res, 400, "Cable Plan not found", "cables");
		}

		var wallet = await WalletModel.findOne({ user: req?.user?._id }),
			factorPrice = Array?.isArray(dataFind) ? findThis?.price : amount;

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
			if (Number(factorPrice) > Number(wallet?.test_available))
				return ErrorResponse(res, 400, "Insuffient wallet fund", "wallet");
		}

		if (req?.userDomain === "live") {
			if (Number(factorPrice) > Number(wallet?.available))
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
			if (Number(factorPrice) > Number(resCheck?.data?.data?.available))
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
						test_available:
							Number(wallet?.test_available) - Number(factorPrice),
					}
				: {
						available: Number(wallet?.available) - Number(factorPrice),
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
					?.join("|")}|TN|C`,
				{
					user: req?.user?._id,
					type: "cables",
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message, "model");
		}

		let resBuy;
		if (req?.userDomain === "live") {
			try {
				resBuy = await axios.post(
					`/api/${
						process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
					}/cables/buy`,
					{
						type,
						smartCardNo,
						amount: factorPrice,
						productsCode,
						packagename,
					},
					{
						baseURL: process?.env?.PROVIDER_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
						},
					}
				);
				console.log({
					cables: resBuy?.data,
					amount: factorPrice,
					email: req?.user?.email,
				});
			} catch (error) {
				let wallet2 = await WalletModel.findOne({ user: req?.user?._id });
				let update1 =
					req?.userDomain === "test"
						? {
								test_available:
									Number(wallet2?.test_available) +
									Number(Array?.isArray(dataFind) ? findThis?.price : amount),
							}
						: {
								available:
									Number(wallet2?.available) +
									Number(Array?.isArray(dataFind) ? findThis?.price : amount),
							};

				await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update1);
				let resErr = error.response?.data;
				var newTransactionFailed = new TransactionModel({
					item_id,
					transactionType: type,
					provider: process.env.PROVIDER_API_NAME,
					deviceProperties: req?.deviceInfo,
					user: req?.user?._id,
					type: "cables",
					properties: {
						type,
						smartCardNo,
						amount: factorPrice,
						productsCode,
						packagename,
						resData: resErr,
					},
					amount: findThis?.price,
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
					description: `${type} cable purchase of NGN ${findThis?.price} ${
						Array?.isArray(dataFind) ? `of ${packagename}` : ""
					} for ${smartCardNo}`,
				});
				newTransactionFailed?.save();

				console.log(
					{ errorAPI: resErr, message: error?.message, mainErr: resErr?.error },
					"cables"
				);

				return ErrorResponse(res, 400, null, null, null, {
					code: resErr?.code,
					reference: item_id,
					error: resErr?.error?.map(item =>
						item?.param?.includes("honourworld")
							? { ...item, param: process.env?.PROVIDER_API_NAME }
							: item
					),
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
			transactionType: type,
			provider: process.env.PROVIDER_API_NAME,
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			type: "cables",
			properties: {
				type,
				smartCardNo,
				amount: factorPrice,
				productsCode,
				packagename,
				resData: resBuy?.data,
			},
			amount: factorPrice,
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
			description: `${type} cable purchase of NGN ${factorPrice} ${
				Array?.isArray(dataFind) ? `of ${packagename}` : ""
			} for ${smartCardNo}`,
			channel: req?.userAuth,
			domain: req?.userDomain,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(factorPrice),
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
			return ErrorResponse(res, 400, error.message, "model");
		}

		var newHistory = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(factorPrice),
			usage: "cables",
			description: packagename,
			deviceProperties: req?.deviceInfo,
			amount: factorPrice,
			item_id: wallet_item_id,
			channel: req?.userAuth,
			domain: req?.userDomain,
		});

		await newHistory?.save();

		let settings = await SettingsModel.find(),
			commission = 1;

		if (settings?.length > 0) {
			commission = settings?.[0]?.cablesCommission;
		}

		var returnValue = (commission / 100) * Number(factorPrice);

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
			return ErrorResponse(res, 400, error.message, "model");
		}

		var debitCommission =
			req?.userDomain === "test" ? wallet?.test_commission : wallet?.commission;

		var newHistory2 = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			prevBalance: Number(debitCommission),
			balance: Number(debitCommission) + Number(returnValue),
			title: "commission",
			type: "credit",
			usage: "electricity",
			description: packagename,
			amount: returnValue,
			item_id: commission_item_id,
			channel: req?.userAuth,
			domain: req?.userDomain,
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

		res.json({
			msg: `${type} cables purchase NGN ${numberWithCommas(
				Number(factorPrice).toFixed(2)
			)} ${
				Array?.isArray(dataFind) ? `of ${packagename}` : ""
			} to ${smartCardNo} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: resBuy?.data?.code ? resBuy?.data?.code : 200,
							reference: item_id,
							description: newTransaction?.description,
							type: newTransaction?.type,
							message: resBuy?.data?.message,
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
							test_available:
								Number(wallet?.test_available) + Number(factorPrice),
							test_commission:
								Number(wallet?.test_commission) - Number(returnValue),
						}
					: {
							available: Number(wallet?.available) - Number(factorPrice),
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

export const validateCableIUC = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { type, smartCardNo } = req.body;

		type = type?.toUpperCase();

		try {
			var resBuy = await axios.post(
				`/api/${
					process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
				}/cables/validate`,
				{ type, smartCardNo },
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: {
						Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
					},
				}
			);
		} catch (error) {
			console.log({
				errorAPI: error.response?.data,
				message: error?.message,
				mainErr: error.response?.data?.error,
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

		res.json({ msg: "Validation successful", data: resBuy?.data?.data });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

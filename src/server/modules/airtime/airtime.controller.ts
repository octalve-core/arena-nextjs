import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import {
	ErrorResponse,
	getUniquePasscode,
	numberWithCommas,
} from "../../lib/api-helpers";
import SettingsModel from "../../models/settings.model";
import TransactionModel from "../../models/transaction.model";
import WalletHistory from "../../models/wallet-history.model";
import WalletModel from "../../models/wallet.model";
import { getSerialNo } from "../data/data.controller";
import axios from "axios";
import UseCaseModel from "../../models/use-case.model";
import bcrypt from "bcryptjs";
import moment from "moment";

export const buyAirtimePlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let usecase = await UseCaseModel.find();

		if (usecase?.[0]?.airtime !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"airtime"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { network, amount, phone, pin, type } = req.body;

		network = network?.toUpperCase();

		let networkArr = ["MTN", "AIRTEL", "GLO", "9MOBILE"];

		if (!networkArr?.includes(network?.toUpperCase()))
			return ErrorResponse(res, 400, "", "", [
				{
					msg: "Invalid network type",
					param: "network",
					suggesstions: networkArr,
				},
			]);

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		if (usecase?.[0]?.airtimeMini > Number(amount))
			return ErrorResponse(
				res,
				400,
				`Minimum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.airtimeMini).toFixed(2)
				)}`,
				"airtimeMini"
			);
		if (usecase?.[0]?.airtimeMax < Number(amount))
			return ErrorResponse(
				res,
				400,
				`Maximum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.airtimeMax).toFixed(2)
				)}`,
				"airtimeMax"
			);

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
					?.join("|")}|TN|A`,
				{
					user: req?.user?._id,
					type: "airtime",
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
			let newType = "vtu";
			if (type && ["vtu", "share&sell"]?.includes(type?.toLowerCase()))
				newType = type;
			try {
				resBuy = await axios.post(
					`/api/${
						process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
					}/airtime/buy`,
					{
						phone: phone?.split(" ")?.join(""),
						network: network?.toUpperCase(),
						amount,
						type: newType,
					},
					{
						baseURL: process?.env?.PROVIDER_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
						},
					}
				);
				console.log({ airtime: resBuy?.data, amount, email: req?.user?.email });
			} catch (error) {
				let wallet2 = await WalletModel.findOne({ user: req?.user?._id });
				let update1 =
					req?.userDomain === "test"
						? {
								test_available:
									Number(wallet2?.test_available) + Number(amount),
							}
						: {
								available: Number(wallet2?.available) + Number(amount),
							};
				await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update1);
				let resErr = error.response?.data;
				var newTransactionFailed = new TransactionModel({
					transactionType: `${network}_AIRTIME`,
					provider: process.env.PROVIDER_API_NAME,
					item_id,
					user: req?.user?._id,
					deviceProperties: req?.deviceInfo,
					type: "airtime",
					properties: {
						network,
						amount,
						phone: phone?.split(" ")?.join(""),
						resData: resErr,
						type,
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
					description: `${network} airtime purchase of NGN ${amount} for ${phone
						?.split(" ")
						?.join("")}`,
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
				});
				newTransactionFailed?.save();

				console.log(
					{ errorAPI: resErr, message: error?.message, mainErr: resErr?.error },
					"airtime"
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
			user: req?.user?._id,
			type: "airtime",
			properties: {
				network,
				amount,
				phone: phone?.split(" ")?.join(""),
				resData: resBuy?.data?.data,
				type,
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
			description: `${network} airtime purchase of NGN ${amount} for ${phone
				?.split(" ")
				?.join("")}`,
			amount,
			domain: req?.userDomain,
			channel: req?.userAuth,
			prevBalance: Number(debitWallet),
			transactionType: `${network}_AIRTIME`,
			provider: process.env.PROVIDER_API_NAME,
			deviceProperties: req?.deviceInfo,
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
			return ErrorResponse(res, 400, error.message, "model");
		}

		var newHistory = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(amount),
			usage: "airtime",
			description: "airtime purchase",
			amount,
			item_id: wallet_item_id,
			domain: req?.userDomain,
			deviceProperties: req?.deviceInfo,
			channel: req?.userAuth,
		});

		await newHistory?.save();

		let settings = await SettingsModel.find(),
			commission = 1;

		if (settings?.length > 0) {
			if (network?.toLowerCase()?.includes("mtn"))
				commission = settings?.[0]?.mtnCommission;
			if (network?.toLowerCase()?.includes("glo"))
				commission = settings?.[0]?.gloCommission;
			if (network?.toLowerCase()?.includes("airtel"))
				commission = settings?.[0]?.airtelCommission;
			if (network?.toLowerCase()?.includes("9mobile"))
				commission = settings?.[0]?.mobile9Commission;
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
			return ErrorResponse(res, 400, error.message, "model");
		}

		var debitComm =
			req?.userDomain === "test" ? wallet?.test_commission : wallet?.commission;

		var newHistory2 = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			prevBalance: Number(debitComm),
			balance: Number(debitComm) + Number(returnValue),
			usage: "airtime",
			title: "commission",
			type: "credit",
			description: "airtime purchase",
			amount: returnValue,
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

		res.json({
			msg: `Airtime purchase NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} for ${phone?.split(" ")?.join("")} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: resBuy?.data?.data?.code ? resBuy?.data?.data?.code : 200,
							reference: item_id,
							description: newTransaction?.description,
							type: newTransaction?.type,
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

export const generateAirtimePin = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		var { name, network, amount, quantity, pin } = req?.body;

		let networkArr = ["MTN", "AIRTEL", "GLO", "9MOBILE"];

		if (!networkArr?.includes(network?.toUpperCase()))
			return ErrorResponse(res, 400, "", "", [
				{
					msg: "Invalid network type",
					param: "network",
					suggesstions: networkArr,
				},
			]);

		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);
		if (Number(quantity) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid quantity, kindly double check",
				"quantity"
			);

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

		let today = moment(moment().subtract(24, "hours"));
		let date = today.toISOString();

		try {
			var item_id = await getSerialNo(
				res,
				TransactionModel,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|TN|AP`,
				{
					user: req?.user?._id,
					type: "airtime",
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message, "model");
		}

		var wallet = await WalletModel.findOne({ user: req?.user?._id }),
			factorPrice = Number(amount) * Number(quantity);

		if (req?.userDomain === "test") {
			if (Number(factorPrice) > Number(wallet?.test_available))
				return ErrorResponse(res, 400, "Insuffient wallet fund", "wallet");
		}

		if (req?.userDomain === "live") {
			if (Number(factorPrice) > Number(wallet?.available))
				return ErrorResponse(res, 400, "Insuffient wallet fund", "wallet");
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
		let resBuy;
		if (req?.userDomain === "live") {
			try {
				resBuy = await axios.post(
					`/api/${
						process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
					}/airtime_pin/buy`,
					{
						name,
						network: network?.toUpperCase(),
						amount,
						quantity,
					},
					{
						baseURL: process?.env?.PROVIDER_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
						},
					}
				);
				console.log({
					airtime_pin: resBuy?.data,
					amount,
					email: req?.user?.email,
				});
			} catch (error) {
				let wallet2 = await WalletModel.findOne({ user: req?.user?._id });
				let update1 =
					req?.userDomain === "test"
						? {
								test_available:
									Number(wallet2?.test_available) + Number(factorPrice),
							}
						: {
								available: Number(wallet2?.available) + Number(factorPrice),
							};
				await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update1);
				let resErr = error.response?.data;
				console.log(
					{ errorAPI: resErr, message: error?.message, mainErr: resErr?.error },
					"airtime_pin"
				);
				var newTransactionFailed = new TransactionModel({
					transactionType: `${network}_AIRTIME_PIN`,
					provider: process.env.PROVIDER_API_NAME,
					item_id,
					user: req?.user?._id,
					deviceProperties: req?.deviceInfo,
					type: "airtime_pin",
					properties: {
						network,
						amount,
						resData: resErr,
						name_on_card: name,
						quantity,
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
					description: `${network} airtime pin purchase of NGN ${amount} for quantity ${quantity}`,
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
				});
				newTransactionFailed?.save();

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
					`airtime_pin`
				);

		var debitWallet =
			req?.userDomain === "test" ? wallet?.test_available : wallet?.available;

		var newTransaction = new TransactionModel({
			item_id,
			user: req?.user?._id,
			provider: process?.env?.PROVIDER_API_NAME,
			type: "airtime_pin",
			deviceProperties: req?.deviceInfo,
			properties: {
				network_amount: amount,
				quantity,
				name_on_card: name,
				network,
				amount: factorPrice,
				resData: resBuy?.data?.data,
				data_pin: resBuy?.data?.data?.data_pin,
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
			description: `${network} Airtime pin purchase of NGN ${numberWithCommas(
				Number(factorPrice).toFixed(2)
			)} for quantity: ${quantity}`,
			domain: req?.userDomain,
			channel: req?.userAuth,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(factorPrice),
			transactionType: `${network}_AIRTIME_PIN`,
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
			prevBalance: debitWallet,
			balance: debitWallet - Number(factorPrice),
			amount: factorPrice,
			description: `${network} airtime pin purchase`,
			item_id: wallet_item_id,
			domain: req?.userDomain,
			channel: req?.userAuth,
			deviceProperties: req?.deviceInfo,
			usage: "airtime_pin",
		});

		await newHistory?.save();

		let settings = await SettingsModel.find(),
			commission = 1;

		if (settings?.length > 0) {
			if (network?.toLowerCase()?.includes("mtn"))
				commission = settings?.[0]?.mtnCardCommission;
			if (network?.toLowerCase()?.includes("glo"))
				commission = settings?.[0]?.gloCardCommission;
			if (network?.toLowerCase()?.includes("airtel"))
				commission = settings?.[0]?.airtelCardCommission;
			if (network?.toLowerCase()?.includes("9mobile"))
				commission = settings?.[0]?.mobile9CardCommission;
		}

		var returnValue = (Number(commission) / 100) * Number(factorPrice);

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

		var debitComm =
			req?.userDomain === "test" ? wallet?.test_commission : wallet?.commission;

		var newHistory2 = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			prevBalance: Number(debitComm),
			balance: Number(debitComm) + Number(returnValue),
			usage: "airtime_pin",
			title: "commission",
			type: "credit",
			description: "airtime pin purchase",
			amount: returnValue,
			item_id: commission_item_id,
			domain: req?.userDomain,
			deviceProperties: req?.deviceInfo,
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

		res.json({
			msg: `${network} Airtime pin purchase of NGN ${numberWithCommas(
				Number(factorPrice).toFixed(2)
			)} for quantity: ${quantity} successful`,
			data:
				req?.userAuth === "api"
					? {
							code: resBuy?.data?.data?.code || 200,
							data_pin: resBuy?.data?.data_pin,
							reference: item_id,
							description: newTransaction?.description,
							type: newTransaction?.type,
							message: newTransaction?.statusText,
						}
					: { ...newTransaction?._doc, user: req?.user },
		});
	} catch (error) {
		if (newHistory) {
			await WalletHistory.findByIdAndDelete(newHistory?._id);
			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(wallet?.test_available) + Number(factorPrice),
							// test_commission:
							// 	Number(wallet?.test_commission) - Number(returnValue),
						}
					: {
							available: Number(wallet?.available) - Number(factorPrice),
							// commission: Number(wallet?.commission) + Number(returnValue),
						};
			await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update);
		}
		if (newTransaction)
			await TransactionModel.findByIdAndDelete(newTransaction?._id);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

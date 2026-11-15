import type { ApiRequest, ApiResponse } from "../../http/types";
import axios from "axios";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import {
	ErrorResponse,
	getUniquePasscode,
	numberWithCommas,
} from "../../lib/api-helpers";
import DataPlanModel from "../../models/data-plan.model";
import TransactionModel from "../../models/transaction.model";
import UseCaseModel from "../../models/use-case.model";
import WalletHistory from "../../models/wallet-history.model";
import WalletModel from "../../models/wallet.model";
import moment from "moment";
import bcrypt from "bcryptjs";
import { referralSystem } from "../electricity/electricity.controller";
import { client } from "../../lib/cache";

export const getNormalDataPlans = async (req: ApiRequest, res: ApiResponse) => {
	try {
		try {
			var res1 = await axios.get(
				`/api/${process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"}/data`,
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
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

		let totalData = await DataPlanModel.find(
				req?.user?.privilege !== "agent" ? { enabler: "enable" } : {}
			).sort("-createdAt"),
			newData = [];

		for (let i = 0; i < totalData?.length; i++) {
			let findThis = res1?.data?.data?.find(
				item =>
					item?.network === totalData?.[i]?.network &&
					Number(item?.planId) === Number(totalData?.[i]?.planId)
			);
			if (findThis) {
				let datum: any = {
					...findThis,
					...totalData?.[i]?._doc,
					provider_price: findThis?.price,
				};
				if (req?.userAuth === "api") {
					delete datum?.updatedAt;
					delete datum?.createdAt;
					delete datum?.domain;
					delete datum?._id;
					delete datum?.__v;
					delete datum?.enabler;
					delete datum?.reseller_price;
					delete datum?.topuser_price;
					datum = {
						...datum,
						price:
							totalData?.[i]?.[
								req?.user?.privilege === "agent"
									? "price"
									: `${req?.user?.privilege}_price`
							],
					};
				}
				if (
					req?.user?.privilege !== "agent" ||
					req?.userAuth?.toLowerCase() === "api"
				)
					delete datum?.provider_price;
				newData?.push(datum);
			}
		}

		let { category, planId } = req?.query;
		if (category && category?.length > 0)
			newData = newData?.filter(item => item?.name === category);
		if (planId && planId?.length > 0)
			newData = newData?.find(item => item?.planId === planId);

		let main: any = {
			msg: "Data plan successfully retrieved",
			data: newData,
		};

		// let success = client.set(
		// 	`${req?.method}${req?.originalUrl}${req?.user?._id}`,
		// 	main,
		// 	60 * 60 * 5
		// );

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const createDataPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { network, planId, price, reseller_price, topuser_price } = req.body;

		if (Number(price) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid price, kindly double check",
				"price"
			);
		if (reseller_price)
			if (Number(reseller_price) <= 0)
				return ErrorResponse(
					res,
					400,
					"Invalid resellers' price, kindly double check",
					"reseller_price"
				);
		if (topuser_price)
			if (Number(topuser_price) <= 0)
				return ErrorResponse(
					res,
					400,
					"Invalid topuser' price, kindly double check",
					"topuser_price"
				);

		try {
			var res1 = await axios.get(
				`/api/${process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"}/data`,
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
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
				"provider"
			);
		}
		let findThis = res1?.data?.data?.find(
			item =>
				item?.network?.toLowerCase() === network?.toLowerCase() &&
				Number(item?.planId) === Number(planId)
		);

		if (!findThis) return ErrorResponse(res, 400, "Data Plan not found");

		let findInPlan = await DataPlanModel.findOne({ network, planId });

		if (findInPlan)
			return ErrorResponse(
				res,
				400,
				"Data Plan with same network and plan type exist, please update the price value if you want to",
				["network", "planId"]
			);

		let newData = new DataPlanModel({
			network,
			price,
			planId,
			reseller_price,
			topuser_price,
		});

		await newData?.save();

		res.json({
			msg: "Data plan successfully created",
			data: { ...findThis, ...newData?._doc, provider_price: findThis?.price },
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const buyDataPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let usecase = await UseCaseModel.find();

		if (usecase?.[0]?.data !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"data"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { network, planId, phone, pin } = req.body;

		try {
			var res1 = await axios.get(
				`${req?.headers.host?.includes("localhost") ? "http" : "https"}://${
					req?.headers.host
				}/api/v1/direct/data`,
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
		let findThis = mainData?.find(
			item =>
				item?.network === network && Number(item?.planId) === Number(planId)
		);

		if (!findThis) return ErrorResponse(res, 400, "Data Plan not found(1)");

		let enablerOption = "enable";

		if (findThis?.name?.toUpperCase() === "MTN_SME") {
			if (usecase?.[0]?.mtnSme !== "enable") enablerOption = "disable";
		}
		if (
			findThis?.name?.toUpperCase() === "MTN_SME_2" ||
			findThis?.name?.toUpperCase() === "MTN_SME2"
		) {
			if (usecase?.[0]?.mtnSme2 !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "MTN_DG") {
			if (usecase?.[0]?.mtnDg !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "MTN_CG") {
			if (usecase?.[0]?.mtnCg !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "AIRTEL_DG") {
			if (usecase?.[0]?.airtelDg !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "AIRTEL_CG") {
			if (usecase?.[0]?.airtelCg !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "AIRTEL_SME") {
			if (usecase?.[0]?.airtelSme !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "GLO_CG") {
			if (usecase?.[0]?.gloCg !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "GLO") {
			if (usecase?.[0]?.gloNormal !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "GLO_DG") {
			if (usecase?.[0]?.gloDg !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "GLO_SME") {
			if (usecase?.[0]?.gloSme !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "9MOBILE") {
			if (usecase?.[0]?.mobile9Normal !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "9MOBILE_CG") {
			if (usecase?.[0]?.mobile9CG !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "9MOBILE_DG") {
			if (usecase?.[0]?.mobile9DG !== "enable") enablerOption = "disable";
		}
		if (findThis?.name?.toUpperCase() === "9MOBILE_SME") {
			if (usecase?.[0]?.mobile9SME !== "enable") enablerOption = "disable";
		}

		if (enablerOption !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				findThis?.name
			);

		var findData = await DataPlanModel.findOne({ network, planId });
		if (!findData) return ErrorResponse(res, 400, "Data Plan not found(2)");

		if (findData?.enabler !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"data"
			);

		var wallet = await WalletModel.findOne({ user: req?.user?._id }),
			factorPrice = findData?.price;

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

		if (
			req?.user?.privilege === "reseller" &&
			Number(findData?.reseller_price) > 0
		)
			factorPrice = Number(findData?.reseller_price);
		if (
			req?.user?.privilege === "topuser" &&
			Number(findData?.topuser_price) > 0
		)
			factorPrice = Number(findData?.topuser_price);
		if (req?.user?.privilege === "agent") factorPrice = Number(findThis?.price);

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
		await WalletModel.findOneAndUpdate({ user: req?.user?._id }, update1, {
			new: true,
		});

		let today = moment(moment().subtract(24, "hours"));
		let date = today.toISOString();

		try {
			var item_id = await getSerialNo(
				res,
				TransactionModel,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|TN|D`,
				{
					user: req?.user?._id,
					type: "data",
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
					`/api/${process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"}/data/buy`,
					{
						phone: phone?.split(" ")?.join(""),
						network,
						planId,
					},
					{
						baseURL: process?.env?.PROVIDER_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
						},
					}
				);
				console.log({
					data: resBuy?.data,
					amount: factorPrice,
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
				var newTransactionFailed = new TransactionModel({
					item_id,
					user: req?.user?._id,
					transactionType: findThis?.name,
					provider: process.env.PROVIDER_API_NAME,
					deviceProperties: req?.deviceInfo,
					type: "data",
					properties: {
						phone: phone?.split(" ")?.join(""),
						network,
						planId,
						amount: factorPrice,
						resData: resErr,
					},
					amount: factorPrice,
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
					description: `${network} Data purchase of NGN ${factorPrice} for ${phone
						?.split(" ")
						?.join("")} | ${findThis?.validity} | ${findThis?.allowance}`,
				});
				newTransactionFailed?.save();

				console.log(
					{ errorAPI: resErr, message: error?.message, mainErr: resErr?.error },
					"data"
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
			transactionType: findThis?.name,
			provider: process.env.PROVIDER_API_NAME,
			type: "data",
			properties: {
				phone: phone?.split(" ")?.join(""),
				network,
				planId,
				amount: factorPrice,
				resData: resBuy?.data?.data,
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
			description: `${network} Data purchase of NGN ${factorPrice} for ${phone
				?.split(" ")
				?.join("")} | ${findThis?.validity} | ${findThis?.allowance}`,
			profit: Number(factorPrice) - Number(findThis?.price),
			domain: req?.userDomain,
			channel: req?.userAuth,
			deviceProperties: req?.deviceInfo,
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
			return ErrorResponse(res, 400, error.message);
		}

		var newHistory = new WalletHistory({
			transaction: newTransaction?._id,
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			prevBalance: debitWallet,
			balance: debitWallet - Number(factorPrice),
			amount: factorPrice,
			description: `${network} ${findThis?.allowance} Data purchase`,
			item_id: wallet_item_id,
			domain: req?.userDomain,
			channel: req?.userAuth,
			usage: "data",
		});

		await newHistory?.save();

		await referralSystem(req, res, usecase, factorPrice, newTransaction?.type);

		res.json({
			msg: `${network} Data purchase NGN ${numberWithCommas(
				Number(factorPrice).toFixed(2)
			)} for ${phone?.split(" ")?.join("")} | ${findThis?.validity} | ${
				findThis?.allowance
			} was successful`,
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
			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(wallet?.test_available) + Number(factorPrice),
						}
					: {
							available: Number(wallet?.available) - Number(factorPrice),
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

export const getSerialNo = async (res, model, category, deepRoot) => {
	try {
		var userInit = await model.find(deepRoot ? deepRoot : {});
		let maxSerial =
			userInit.length > 0
				? userInit.map(
						item =>
							category === item.item_id.substring(0, category.length) &&
							Number(
								item.item_id.slice(
									category.length + 1,
									item?.item_id?.lastIndexOf("|")
								)
							)
					)
				: [];
		let initSerial =
			maxSerial.length === 0 ? 0 : Math.max(...maxSerial.map(item => item));
		let finalSerial = initSerial + 1;

		if (finalSerial <= 9) {
			return `${category}|0${finalSerial}|${moment().format(
				"YYYYMMDDHHmmssASSS"
			)}`;
		} else {
			return `${category}|${finalSerial}|${moment().format(
				"YYYYMMDDHHmmssASSS"
			)}`;
		}
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			msg: error.message,
		});
	}
};

export const updateDataPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { price, enabler, reseller_price, topuser_price } = req.body,
			{ id } = req?.params;

		if (Number(price) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid price, kindly double check",
				"price"
			);
		if (Number(reseller_price) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid resellers' price, kindly double check",
				"reseller_price"
			);
		if (Number(topuser_price) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid topuser' price, kindly double check",
				"topuser_price"
			);
		let valueArr = ["disable", "enable"];

		if (enabler)
			if (!valueArr?.includes(enabler))
				return ErrorResponse(res, 400, null, null, [
					{
						msg: "Request type not valid",
						param: "enabler",
						suggestions: valueArr,
					},
				]);

		let checkId = isValidObjectId(id);
		if (!checkId) return ErrorResponse(res, 400, "Data Plan not found");

		let findThisIn = await DataPlanModel.findById(id);

		if (!findThisIn) return ErrorResponse(res, 400, "Data Plan not found");

		await DataPlanModel.findByIdAndUpdate(
			findThisIn?._id,
			{
				price: Number(price) ? Number(price) : Number(findThisIn?.price),
				reseller_price: Number(reseller_price)
					? Number(reseller_price)
					: Number(findThisIn?.reseller_price),
				topuser_price: Number(topuser_price)
					? Number(topuser_price)
					: Number(findThisIn?.topuser_price),
				enabler: enabler ? enabler : findThisIn?.enabler,
			},
			{ new: true }
		);

		let getNew = await DataPlanModel.findById(id);

		try {
			var res1 = await axios.get(
				`/api/${process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"}/data`,
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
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
				"provider"
			);
		}
		let findThis = res1?.data?.data?.find(
			item =>
				item?.network?.toLowerCase() === getNew?.network?.toLowerCase() &&
				Number(item?.planId) === Number(getNew?.planId)
		);

		res.json({
			msg: "Data plan successfully updated",
			data: { ...findThis, ...getNew?._doc, provider_price: findThis?.price },
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteDataPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.params;

		let checkId = isValidObjectId(id);
		if (!checkId) return ErrorResponse(res, 400, "Data Plan not found");

		let findThisIn = await DataPlanModel.findById(id);

		if (!findThisIn) return ErrorResponse(res, 400, "Data Plan not found");

		await DataPlanModel.findByIdAndDelete(findThisIn?._id, { new: true });

		res.json({
			msg: "Data plan successfully deleted",
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

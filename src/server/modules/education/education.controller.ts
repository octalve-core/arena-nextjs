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
import { referralSystem } from "../electricity/electricity.controller";
import moment from "moment";
import { dataValidationControl } from "../user/user.controller";
import EducationPlanModel from "../../models/education-plan.model";
import ContentModel from "../../models/content.model";
import { isValidObjectId } from "../../middleware/auth";

export const buyEducationPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let usecase = await UseCaseModel.find();

		if (usecase?.[0]?.education !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"education"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { type, numberOfPin, subType, jambID, pin } = req?.body;

		if (type?.toUpperCase() === "JAMB") {
			let subTypeArr = ["utme", "de"];
			if (!subTypeArr?.includes(subType?.toLowerCase()))
				return ErrorResponse(res, 400, "", "", [
					{
						msg: "Sub type invalid",
						param: "subType",
						suggestions: subTypeArr,
					},
				]);

			if (!jambID) return ErrorResponse(res, 400, "Jamb ID required", "jambID");
		}

		if (Number(numberOfPin) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid number of pin(s), kindly double check",
				"numberOfPin"
			);

		try {
			var res1 = await axios.get(
				`${req?.headers.host?.includes("localhost") ? "http" : "https"}://${
					req?.headers.host
				}/api/v1/direct/education`,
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
		console.log({ mainData }, "education");
		let eduCheck = mainData?.find(item => {
			let checker = item?.type || item;
			return checker && checker?.toUpperCase() === type?.toUpperCase();
		});
		if (!eduCheck) return ErrorResponse(res, 404, "Invalid type", "type");

		var amount = eduCheck?.price,
			factorPrice = Number(amount) * Number(numberOfPin);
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

		let today = moment(moment().subtract(24, "hours"));
		let date = today.toISOString();

		try {
			var item_id = await getSerialNo(
				res,
				TransactionModel,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|TN|ED`,
				{
					user: req?.user?._id,
					type: "education",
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
					}/education/buy`,
					{
						type,
						subType,
						numberOfPin,
						jambID,
					},
					{
						baseURL: process?.env?.PROVIDER_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
						},
					}
				);
				console.log({
					education: resBuy?.data,
					amount,
					email: req?.user?.email,
					factorPrice,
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
					transactionType: type,
					provider: process.env.PROVIDER_API_NAME,
					item_id,
					user: req?.user?._id,
					deviceProperties: req?.deviceInfo,
					type: "education",
					properties: {
						type,
						numberOfPin,
						amount,
						resData: resErr,
						subType,
						jambID,
						mainAmount: factorPrice,
					},
					status: false,
					code: resErr?.code ? resErr?.code : 300,
					reference: resErr?.reference ? resErr?.reference : item_id,
					statusText: resErr?.error?.[0]?.msg
						? Array.isArray(resErr?.error?.[0]?.msg)
							? resErr?.error?.[0]?.msg?.[0]
							: resErr?.error?.[0]?.msg?.toString()
						: "failed",
					description: `${type} education purchase NGN ${amount} for ${numberOfPin} pin(s)`,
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
					"education"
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
					"honourworld"
				);

		var debitWallet =
			req?.userDomain === "test" ? wallet?.test_available : wallet?.available;

		var newTransaction = new TransactionModel({
			item_id,
			user: req?.user?._id,
			deviceProperties: req?.deviceInfo,
			transactionType: type,
			type: "education",
			properties: {
				amount,
				numberOfPin,
				mainAmount: factorPrice,
				type,
				subType,
				jambID,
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
			description: `${type} education purchase NGN ${amount} for ${numberOfPin} pin(s)`,
			domain: req?.userDomain,
			channel: req?.userAuth,
			prevBalance: Number(debitWallet),
			balance: Number(debitWallet) - Number(factorPrice),
			code: resBuy?.data?.code ? resBuy?.data?.code : 200,
			provider: process.env.PROVIDER_API_NAME,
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
			usage: "education",
			description: `${type} education purchase`,
			amount: factorPrice,
			item_id: wallet_item_id,
			domain: req?.userDomain,
			deviceProperties: req?.deviceInfo,
			channel: req?.userAuth,
		});

		await newHistory?.save();

		let settings = await SettingsModel.find(),
			commission = 1;

		if (settings?.length > 0) {
			commission = settings?.[0]?.educationCommission;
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

		var debitComm =
			req?.userDomain === "test" ? wallet?.test_commission : wallet?.commission;

		var newHistory2 = new WalletHistory({
			transaction: newTransaction?._id,
			deviceProperties: req?.deviceInfo,
			user: req?.user?._id,
			prevBalance: Number(debitComm),
			balance: Number(debitComm) + Number(returnValue),
			usage: "education",
			title: "commission",
			type: "credit",
			description: "education purchase",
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

		await referralSystem(req, res, usecase, factorPrice, newTransaction?.type);

		res.json({
			msg: `${type} Education purchase NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} for ${numberOfPin} pin(s) was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: resBuy?.data?.data?.code ? resBuy?.data?.data?.code : 200,
							data_pin: newTransaction?.properties?.data_pin,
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

export const validateEducation = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { type, subType, jambID } = req?.body;

		if (type?.toUpperCase() === "JAMB") {
			let subTypeArr = ["utme", "de"];
			if (!subTypeArr?.includes(subType?.toLowerCase()))
				return ErrorResponse(res, 400, "", "", [
					{
						msg: "Sub type invalid",
						param: "subType",
						suggestions: subTypeArr,
					},
				]);

			if (!jambID) return ErrorResponse(res, 400, "Jamb ID required", "jambID");
		}

		type = type?.toUpperCase();

		try {
			var res1 = await axios.get(
				["spikemobile", "teetop", "honourworld"]?.includes(
					process.env.PROVIDER_API_NAME
				)
					? `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/education`
					: `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/direct/education`,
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
			let name = item?.type ? item?.type?.toUpperCase() : item?.toUpperCase();
			return name?.includes(type?.toUpperCase());
		});

		if (!findThis) return ErrorResponse(res, 400, "Education Plan not found");

		try {
			var resBuy = await axios.post(
				`/api/${
					process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
				}/education/validate`,
				{ type, subType, jambID },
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

export const createEducationPlan = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { type, price, resellerPrice, topuserPrice, image } = req.body;

		var finalData = [],
			savedData = [],
			errArr = [];

		if (Number(price) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid price, kindly double check",
				"price"
			);
		if (resellerPrice)
			if (Number(resellerPrice) <= 0)
				errArr.push({
					msg: "Invalid resellers' price, kindly double check",
					param: "resellerPrice",
				});
		if (topuserPrice)
			if (Number(topuserPrice) <= 0)
				errArr.push({
					msg: "Invalid topuser' price, kindly double check",
					param: "price",
				});

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		await dataValidationControl(
			res,
			[image],
			finalData,
			savedData,
			errArr,
			"image"
		);

		let findInPlan = await EducationPlanModel.findOne({
			type: type?.toUpperCase(),
		});

		if (findInPlan)
			return ErrorResponse(res, 400, "Education Plan with same type exist", [
				"type",
			]);

		let newEducation = new EducationPlanModel({
			price,
			type: type?.toUpperCase(),
			resellerPrice,
			topuserPrice,
			image: savedData?.[0],
		});

		await newEducation?.save();

		for (let f = 0; f < savedData.length; f++) {
			try {
				await ContentModel.findByIdAndUpdate(
					savedData[f],
					{
						reference: newEducation?._id,
						user: req?.user?._id,
					},
					{ new: true }
				);
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}
		}

		let getNew = await EducationPlanModel.findById(newEducation?._id);

		res.json({
			msg: "Education plan successfully created",
			data: getNew,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updateEducationPlan = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { price, enabler, resellerPrice, topuserPrice, image } = req.body,
			{ id } = req?.params;

		var finalData = [],
			savedData = [],
			errArr = [];

		if (Number(price) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid price, kindly double check",
				"price"
			);
		if (resellerPrice)
			if (Number(resellerPrice) <= 0)
				errArr.push({
					msg: "Invalid resellers' price, kindly double check",
					param: "resellerPrice",
				});
		if (topuserPrice)
			if (Number(topuserPrice) <= 0)
				errArr.push({
					msg: "Invalid topuser' price, kindly double check",
					param: "price",
				});

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		if (!image?._id) {
			await dataValidationControl(
				res,
				[image],
				finalData,
				savedData,
				errArr,
				"image"
			);
		}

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
		if (!checkId) return ErrorResponse(res, 400, "Education Plan not found");

		let findThisIn = await EducationPlanModel.findOne({
			_id: id,
			domain: req?.userDomain,
		});

		if (!findThisIn) return ErrorResponse(res, 400, "Education Plan not found");

		await EducationPlanModel.findByIdAndUpdate(
			findThisIn?._id,
			{
				price: Number(price) ? Number(price) : Number(findThisIn?.price),
				resellerPrice: Number(resellerPrice)
					? Number(resellerPrice)
					: Number(findThisIn?.resellerPrice),
				topuserPrice: Number(topuserPrice)
					? Number(topuserPrice)
					: Number(findThisIn?.topuserPrice),
				enabler: enabler ? enabler : findThisIn?.enabler,
				image: !image?._id ? savedData?.[0] : findThisIn?.image,
			},
			{ new: true }
		);

		if (!image?._id) {
			for (let f = 0; f < savedData.length; f++) {
				try {
					await ContentModel.findByIdAndUpdate(
						savedData[f],
						{
							reference: findThisIn?._id,
							user: req?.user?._id,
						},
						{ new: true }
					);
				} catch (error) {
					console.log({ error: error.message });
					return ErrorResponse(res, 400, error.message);
				}
			}
		}

		let getNew = await EducationPlanModel.findById(id);

		res.json({
			msg: "Education Plan successfully updated",
			data: getNew,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteEducationPlan = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.params;

		let checkId = isValidObjectId(id);
		if (!checkId) return ErrorResponse(res, 400, "Education Plan not found");

		let findThisIn = await EducationPlanModel.findOne({
			_id: id,
			domain: req?.userDomain,
		});

		if (!findThisIn) return ErrorResponse(res, 400, "Education Plan not found");

		await EducationPlanModel.findByIdAndDelete(findThisIn?._id);

		res.json({
			msg: "Education Plan successfully deleted",
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getEducationPlans = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let find: any = {};
		let totalEducation = await EducationPlanModel.find(find)
			.sort("-createdAt")
			.select(
				req?.userAuth === "api"
					? "topuserPrice type price resellerPrice image"
					: ""
			);

		var returnedData = [];

		for (let d = 0; d < totalEducation.length; d++) {
			if (req?.userAuth === "api") {
				let datum: any = {
					price:
						totalEducation?.[d]?.resellerPrice || totalEducation?.[d]?.price,
					image: totalEducation?.[d]?.image,
					type: totalEducation?.[d]?.type,
				};
				returnedData?.push(datum);
			} else {
				let reD: any = { ...totalEducation?.[d]?._doc },
					price = totalEducation?.[d]?.price;
				if (!req?.user?.isAdmin) {
					if (req?.user?.privilege === "reseller")
						price =
							totalEducation?.[d]?.resellerPrice || totalEducation?.[d]?.price;
					if (req?.user?.privilege === "topuser")
						price =
							totalEducation?.[d]?.topuserPrice || totalEducation?.[d]?.price;
				}
				reD = { ...reD, price };
				returnedData?.push(reD);
			}
		}

		let sender: any = {
			msg: "Education plans successfully retrieved",
			data: returnedData,
		};

		res.json(sender);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

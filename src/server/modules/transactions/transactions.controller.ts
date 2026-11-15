import type { ApiRequest, ApiResponse, NextFn } from "../../http/types";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import {
	APIfeatures,
	ErrorResponse,
	pagination,
	numberWithCommas,
	getUniquePasscode,
} from "../../lib/api-helpers";
import DataPlanModel from "../../models/data-plan.model";
import TransactionModel from "../../models/transaction.model";
import UseCaseModel from "../../models/use-case.model";
import UserModel from "../../models/user.model";
import WalletHistory from "../../models/wallet-history.model";
import WalletModel from "../../models/wallet.model";
import { getSerialNo } from "../data/data.controller";
import axios from "axios";
import EducationPlanModel from "../../models/education-plan.model";
import EducationPinModel from "../../models/education-pin.model";
import moment from "moment";
import { client } from "../../lib/cache";
import crypto from "crypto";
import ApikeyModel from "../../models/apikey.model";
import WebhookModel from "../../models/webhook.model";

export const getCachedProduct = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		let findCheck = client.get(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`
		);

		if (findCheck) return res.json(findCheck);

		next();
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			data: [{ msg: `Server: ${error.message}`, path: "server" }],
		});
	}
};

export const WebhookLink = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let { event, data } = req?.body;

		res.json({ msg: "Viola", data: { event, data } });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getTransactions = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let {
			type,
			user,
			search,
			streamline,
			category,
			network,
			status,
			caseType,
		} = req?.query;

		let find: any = { domain: req?.userDomain };

		let typeArr = [
			"all",
			"cables",
			"electricity",
			"data",
			"airtime",
			"airtime_pin",
			"education",
		];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 404, "Transaction type not found");

		if (streamline) {
			if (
				streamline === "day" ||
				streamline === "month" ||
				streamline === "week"
			) {
				let today = moment();
				let date = today.startOf(streamline).subtract(1, "hour").toISOString();

				find = {
					...find,
					createdAt: {
						$gte: date,
					},
				};
			}
		}

		if (type && type === "all") {
			if (req?.user?.privilege !== "agent") {
				find = { ...find, user: req?.user?._id };
				req.query = {
					...req?.query,
					limit: req?.query?.limit ? req?.query?.limit : 400,
				};
			}
			if (req?.user?.privilege === "agent") {
				req.query = {
					...req?.query,
					limit: req?.query?.limit ? req?.query?.limit : 1000,
				};
			}
		} else {
			find = { ...find, user: req?.user?._id };
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 200,
			};
		}
		console.log({ query: req?.query });
		if (type && type !== "all") {
			if (!user) {
				find = { ...find, type };
			} else {
				let checkId = isValidObjectId(user);

				if (!checkId) return ErrorResponse(res, 404, "User not found", "user");
				let checkUser = await UserModel.findById(user);
				if (!checkUser)
					return ErrorResponse(res, 404, "User not found", "user");
				find = { ...find, user };
			}
		}

		if (category && category?.length > 0)
			find = {
				...find,
				transactionType: { $regex: category, $options: "i" },
			};
		if (caseType && caseType?.length > 0)
			find = {
				...find,
				type: { $regex: caseType, $options: "i" },
			};
		if (network && network?.length > 0)
			find = {
				...find,
				"properties.network": { $regex: network, $options: "i" },
			};
		if (status && Number(status))
			find = {
				...find,
				code: Number(status),
			};

		if (search && search?.length > 0) {
			let find2 = [
				{
					item_id: { $regex: search, $options: "i" },
				},
				{
					description: { $regex: search, $options: "i" },
				},
				{
					reference: { $regex: search, $options: "i" },
				},
			];
			find = {
				...find,
				$or: [...find2],
			};
		}

		let features = new APIfeatures(
			TransactionModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query
			.populate("user", "firstName lastName email telephone")
			.select(`${req?.user?.privilege === "agent" ? "" : "-profit"}`);

		let totalData = await TransactionModel.find(find);

		let paginate = pagination(
			totalData?.length,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: `${type} transaction successfully retrieved`,
			data,
			paginate,
			search,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}`,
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

export const getDataTransactions = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let find: any = { domain: req?.userDomain },
			{ type, search, streamline, category, network, status, caseType } =
				req.query;

		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 300,
		};

		if (type === "all") {
			find = { ...find, user: req?.user?._id };
		} else {
			find = { ...find, type: "data", status: true, code: 200 };
		}

		if (streamline) {
			if (
				streamline === "day" ||
				streamline === "month" ||
				streamline === "week"
			) {
				let today = moment();
				let date = today.startOf(streamline).subtract(1, "hour").toISOString();

				find = {
					...find,
					createdAt: {
						$gte: date,
					},
				};
			} else {
				var checkdate = moment(streamline);
				if (checkdate.isValid()) {
					let date1 = new Date(
							`${moment(streamline).add(1, "d").format("YYYY-MM-DD")} 00:00:00`
						).toISOString(),
						date2 = new Date(
							`${moment(streamline)
								.subtract(1, "d")
								.format("YYYY-MM-DD")} 00:00:00`
						).toISOString(),
						find: any = {
							// @ts-expect-error LEGACY BUG: variable is undefined/uninitialised here; throws ReferenceError at runtime (see docs/issues)
							...find,
							createdAt: {
								$gte: date1,
								$lt: date2,
							},
						};
				}
			}
		}

		if (category && category?.length > 0)
			find = {
				...find,
				transactionType: { $regex: category, $options: "i" },
			};
		if (caseType && caseType?.length > 0)
			find = {
				...find,
				type: { $regex: caseType, $options: "i" },
			};
		if (network && network?.length > 0)
			find = {
				...find,
				"properties.network": { $regex: network, $options: "i" },
			};
		if (status && Number(status))
			find = {
				...find,
				code: Number(status),
			};

		if (search && search?.length > 0) {
			let find2 = [
				{
					item_id: { $regex: search, $options: "i" },
				},
				{
					description: { $regex: search, $options: "i" },
				},
				{
					reference: { $regex: search, $options: "i" },
				},
			];

			find = {
				...find,
				$or: [...find2],
			};
		}

		let features = new APIfeatures(
			TransactionModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query
			.populate("user", "firstName lastName email telephone")
			.select(`${req?.user?.privilege === "agent" ? "" : "-profit"}`);

		let totalData = await TransactionModel.find(find);

		let paginate = pagination(
			totalData?.length,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		let main: any = {
			msg: `${
				type === "all" ? "" : "Data profit"
			} transaction successfully retrieved`,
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

export const addUserTransaction = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var {
			category,
			user,
			network,
			amount,
			phone,
			type,
			smartCardNo,
			productsCode,
			packagename,
			disco,
			phoneNumber,
			meterNo,
			planId,
			reference,
			numberOfPin,
			token,
			unit,
		} = req?.body;

		var categoryArr = ["airtime", "data", "cables", "electricity", "education"];

		if (!categoryArr?.includes(category))
			return ErrorResponse(res, 400, "", "", [
				{
					msg: "Category type not valid",
					param: "category",
					suggestions: categoryArr,
				},
			]);

		let checkId = isValidObjectId(user);
		if (!checkId) return ErrorResponse(res, 400, "User not valid", "user");

		let userCheck = await UserModel.findById(user),
			errArr = [];

		if (!userCheck) return ErrorResponse(res, 400, "User not found", "user");

		let usecase = await UseCaseModel.find();

		if (category === categoryArr[0]) {
			if (!network) errArr.push({ msg: "Network required", param: "network" });
			if (!reference)
				errArr.push({ msg: "Reference required", param: "network" });
			if (!phone)
				errArr.push({ msg: "Phone number required", param: "network" });
			if (!amount) errArr.push({ msg: "Amount required", param: "network" });
			if (Number(amount) <= 0)
				errArr.push({
					msg: "Invalid amount, kindle double check",
					param: "amount",
				});

			if (usecase?.[0]?.airtimeMini > Number(amount))
				errArr.push({
					msg: `Minimum amount that can be initiated is NGN ${numberWithCommas(
						Number(usecase?.[0]?.airtimeMini).toFixed(2)
					)}`,
					param: "airtimeMini",
				});
			if (usecase?.[0]?.airtimeMax < Number(amount))
				errArr.push({
					msg: `Maximum amount that can be initiated is NGN ${numberWithCommas(
						Number(usecase?.[0]?.airtimeMax).toFixed(2)
					)}`,
					param: "airtimeMax",
				});
		}
		if (category === categoryArr[1]) {
			if (!reference)
				errArr.push({ msg: "Reference required", param: "network" });
			if (!network) errArr.push({ msg: "Network required", param: "network" });
			if (!phone)
				errArr.push({ msg: "Phone number required", param: "network" });
			if (!planId) errArr.push({ msg: "Plan required", param: "planId" });
		}
		if (category === categoryArr[2]) {
			if (!type) errArr.push({ msg: "Cable type required", param: "type" });
			if (!smartCardNo)
				errArr.push({
					msg: "Smart card Number required",
					param: "smartCardNo",
				});
			if (type?.toUpperCase() !== "STARTIMES") {
				if (!productsCode)
					errArr.push({ msg: "Product code required", param: "productsCode" });
				if (!packagename)
					errArr.push({ msg: "Package name required", param: "packagename" });
			} else {
				if (!amount) errArr.push({ msg: "Amount required", param: "amount" });
				if (Number(amount) <= 0)
					errArr.push({
						msg: "Invalid amount, kindle double check",
						param: "amount",
					});
			}
			if (!reference)
				errArr.push({ msg: "Reference required", param: "network" });
		}
		if (category === categoryArr[3]) {
			if (!type)
				errArr.push({ msg: "Electricity type required", param: "type" });
			if (!meterNo)
				errArr.push({
					msg: "Meter Number required",
					param: "meterNo",
				});
			if (!disco) errArr.push({ msg: "Disco code required", param: "disco" });
			if (!phoneNumber)
				errArr.push({ msg: "Phone number required", param: "phoneNumber" });
			if (!token)
				errArr.push({ msg: "Electricty token required", param: "phoneNumber" });
			if (!unit)
				errArr.push({ msg: "Electricty unit required", param: "phoneNumber" });
			if (!reference)
				errArr.push({ msg: "Reference required", param: "network" });
			if (!amount) errArr.push({ msg: "Amount required", param: "network" });
			if (Number(amount) <= 0)
				errArr.push({
					msg: "Invalid amount, kindle double check",
					param: "amount",
				});
		}
		if (category === categoryArr[4]) {
			if (!type)
				errArr.push({ msg: "Education type required", param: "amount" });
			if (!numberOfPin)
				errArr.push({ msg: "Number of Pin required", param: "numberOfPin" });
		}

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		var wallet = await WalletModel.findOne({ user }),
			message;

		if (category === categoryArr[0]) {
			try {
				var res1 = await axios.get(`/api/v1/get/networks`, {
					baseURL: process?.env?.HONOURWORLD_API_ENDPOINT,
					headers: {
						Authorization: `Bearer ${process.env.HONOURWORLD_API_KEY}`,
					},
				});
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
					"honourworld"
				);
			}
			// console.log({ res1: res1?.data });
			let newNetwork = await res1?.data?.message
				?.split(",")
				?.map(item => item?.trim());
			let findThis = newNetwork?.find(item => item === network);

			if (!findThis)
				return ErrorResponse(res, 400, "Network Plan not found", "network");

			try {
				var item_id = await getSerialNo(res, TransactionModel, "TN|A", {
					user,
					type: "airtime",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message, "model");
			}

			var newTransaction = new TransactionModel({
				item_id,
				user,
				type: "airtime",
				properties: {
					network,
					amount,
					phone,
					resData: {
						code: 200,
						reference,
						message: "successful",
					},
				},
				reference: reference ? reference : getUniquePasscode(10),
				statusText: "success",
				description: `${network} airtime purchase of NGN ${amount} for ${phone} agent input`,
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
						: Number(wallet?.available) - Number(amount),
				case: "manual",
			});
			newTransaction?.save();

			try {
				var wallet_item_id = await getSerialNo(res, WalletHistory, "WH|W", {
					user,
					title: "wallet",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message, "model");
			}

			var newHistory = new WalletHistory({
				transaction: newTransaction?._id,
				user,
				prevBalance:
					req?.userDomain === "test"
						? wallet?.test_available
						: wallet?.available,
				balance:
					req?.userDomain === "test"
						? wallet?.test_available
						: Number(wallet?.available) - Number(amount),
				usage: "airtime",
				description: "airtime purchase agent input",
				amount,
				item_id: wallet_item_id,
				domain: req?.userDomain,
				channel: req?.userAuth,
				case: "manual",
			});

			await newHistory?.save();

			let update =
				req?.userDomain === "test"
					? {
							test_available: Number(wallet?.test_available) - Number(amount),
						}
					: {
							available: Number(wallet?.available) - Number(amount),
						};
			await WalletModel.findOneAndUpdate({ user }, update);
			message = `Airtime purchase NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} for ${phone} successful`;
		}

		if (category === categoryArr[1]) {
			try {
				var res1 = await axios.get(`/api/v1/get/data/plans`, {
					baseURL: process?.env?.HONOURWORLD_API_ENDPOINT,
					headers: {
						Authorization: `Bearer ${process.env.HONOURWORLD_API_KEY}`,
					},
				});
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
					"honourworld"
				);
			}
			// console.log({ res1: res1?.data });
			let findThis = res1?.data?.find(
				item =>
					item?.network === network && Number(item?.planId) === Number(planId)
			);

			if (!findThis) return ErrorResponse(res, 400, "Data Plan not found(1)");
			var findData = await DataPlanModel.findOne({ network, planId });
			if (!findData) return ErrorResponse(res, 400, "Data Plan not found(2)");

			try {
				var item_id = await getSerialNo(res, TransactionModel, "TN|D", {
					user,
					type: "data",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}

			var factorPrice = findData?.price;

			if (
				userCheck?.privilege === "reseller" &&
				Number(findData?.reseller_price) > 0
			)
				factorPrice = Number(findData?.reseller_price);
			if (
				userCheck?.privilege === "topuser" &&
				Number(findData?.topuser_price) > 0
			)
				factorPrice = Number(findData?.topuser_price);
			if (userCheck?.privilege === "agent")
				factorPrice = Number(findThis?.price);

			var newTransaction = new TransactionModel({
				item_id,
				user,
				type: "data",
				properties: {
					phone,
					network,
					planId,
					amount: factorPrice,
					resData: {
						code: 200,
						reference,
						message: "successful",
					},
				},
				amount: factorPrice,
				reference: reference ? reference : getUniquePasscode(10),
				statusText: "success",
				description: `${network} Data purchase of NGN ${factorPrice} for ${phone} | ${findThis?.validity} | ${findThis?.allowance} agent input`,
				profit: Number(factorPrice) - Number(findThis?.price),
				domain: req?.userDomain,
				channel: req?.userAuth,
				prevBalance:
					req?.userDomain === "test"
						? wallet?.test_available
						: wallet?.available,
				balance:
					req?.userDomain === "test"
						? wallet?.test_available
						: Number(wallet?.available) - Number(factorPrice),
				case: "manual",
			});
			newTransaction?.save();
			try {
				var wallet_item_id = await getSerialNo(res, WalletHistory, "WH|W", {
					user,
					title: "wallet",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}

			var newHistory = new WalletHistory({
				transaction: newTransaction?._id,
				user,
				prevBalance:
					req?.userDomain === "test"
						? wallet?.test_available
						: wallet?.available,
				balance:
					req?.userDomain === "test"
						? wallet?.test_available
						: Number(wallet?.available) - Number(factorPrice),
				amount: factorPrice,
				description: `${network} ${findThis?.allowance} Data purchase agent input`,
				item_id: wallet_item_id,
				domain: req?.userDomain,
				channel: req?.userAuth,
				usage: "data",
				case: "manual",
			});

			await newHistory?.save();

			let update =
				req?.userDomain === "test"
					? {
							test_available: Number(wallet?.test_available) - Number(amount),
						}
					: {
							available: Number(wallet?.available) - Number(factorPrice),
						};

			await WalletModel.findOneAndUpdate({ user }, update);

			message = `${network} Data purchase NGN ${numberWithCommas(
				Number(factorPrice).toFixed(2)
			)} for ${phone} | ${findThis?.validity} | ${
				findThis?.allowance
			} successful`;
		}

		if (category === categoryArr[2]) {
			if (type?.toUpperCase() !== "STARTIMES") {
				try {
					var res1 = await axios.get(`/api/v1/fetch/packages`, {
						baseURL: process?.env?.HONOURWORLD_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${process.env.HONOURWORLD_API_KEY}`,
						},
					});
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
						"honourworld"
					);
				}
				let dataFind;
				for (let i = 0; i < res1?.data?.length; i++) {
					if (
						res1?.data?.[i]?.[0]?.name
							?.toLowerCase()
							?.includes(type?.toLowerCase())
					) {
						dataFind = res1?.data?.[i];
					}
					// console.log({ i: res1?.data?.[i] }, i);
				}
				var findThis = dataFind?.find(
					item => item?.name === packagename && item?.code === productsCode
				);

				if (!findThis)
					return ErrorResponse(res, 400, "Cable Plan not found", "cables");
			}
			try {
				var item_id = await getSerialNo(res, TransactionModel, "TN|C", {
					user,
					type: "cables",
				});

				var newTransaction = new TransactionModel({
					item_id,
					user,
					type: "cables",
					properties: {
						type,
						smartCardNo,
						amount:
							type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount,
						productsCode,
						packagename,
						resData: {
							code: 200,
							reference,
							message: "successful",
						},
					},
					amount:
						type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount,
					reference: reference ? reference : getUniquePasscode(10),
					statusText: "success",
					description: `${type} cable purchase of NGN ${
						type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount
					} ${
						type?.toUpperCase() !== "STARTIMES" ? `of ${packagename}` : ""
					} for ${smartCardNo} agent input`,
					channel: req?.userAuth,
					domain: req?.userDomain,
					prevBalance:
						req?.userDomain === "test"
							? wallet?.test_available
							: wallet?.available,
					balance:
						req?.userDomain === "test"
							? wallet?.test_available
							: Number(wallet?.available) -
								Number(
									type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount
								),
					case: "manual",
				});
				newTransaction?.save();

				try {
					var wallet_item_id = await getSerialNo(res, WalletHistory, "WH|W", {
						user,
						title: "wallet",
					});
				} catch (error) {
					console.log({ error: error.message });
					return ErrorResponse(res, 400, error.message, "model");
				}

				var newHistory = new WalletHistory({
					transaction: newTransaction?._id,
					user,
					prevBalance:
						req?.userDomain === "test"
							? wallet?.test_available
							: wallet?.available,
					balance:
						req?.userDomain === "test"
							? wallet?.test_available
							: Number(wallet?.available) -
								Number(
									type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount
								),
					usage: "cables",
					description: `${packagename} agent input`,
					amount:
						type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount,
					item_id: wallet_item_id,
					channel: req?.userAuth,
					domain: req?.userDomain,
					case: "manual",
				});

				await newHistory?.save();
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message, "model");
			}

			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(wallet?.test_available) -
								Number(
									type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount
								),
						}
					: {
							available:
								Number(wallet?.available) -
								Number(
									type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount
								),
						};

			await WalletModel.findOneAndUpdate({ user }, update);
			message = `Cables purchase NGN ${numberWithCommas(
				Number(
					type?.toUpperCase() !== "STARTIMES" ? findThis?.price : amount
				).toFixed(2)
			)} ${
				type?.toUpperCase() !== "STARTIMES" ? `of ${packagename}` : ""
			} to ${smartCardNo} successful`;
		}

		if (category === categoryArr[3]) {
			try {
				var res1 = await axios.get(`/api/v1/disco/types`, {
					baseURL: process?.env?.HONOURWORLD_API_ENDPOINT,
					headers: {
						Authorization: `Bearer ${process.env.HONOURWORLD_API_KEY}`,
					},
				});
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
					"honourworld"
				);
			}
			let findThis = res1?.data?.find(item => item?.includes(disco));

			if (!findThis)
				return ErrorResponse(res, 400, "Electricity Plan not found");

			try {
				var item_id = await getSerialNo(res, TransactionModel, "TN|E", {
					user,
					type: "electricity",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}

			var newTransaction = new TransactionModel({
				item_id,
				user,
				type: "electricity",
				properties: {
					type,
					disco,
					phoneNumber,
					amount,
					meterNo,
					resData: {
						token,
						unit,
						code: 200,
						reference,
						message: "successful",
					},
				},
				amount,
				reference: reference ? reference : getUniquePasscode(10),
				statusText: "success",
				description: `${disco} ${type?.toLowerCase()} electricity purchase of NGN ${amount} for ${meterNo} agent input`,
				domain: req?.userDomain,
				channel: req?.userAuth,
				prevBalance:
					req?.userDomain === "test"
						? wallet?.test_available
						: wallet?.available,
				balance:
					req?.userDomain === "test"
						? wallet?.test_available
						: Number(wallet?.available) - Number(amount),
				case: "manual",
			});
			newTransaction?.save();

			try {
				var wallet_item_id = await getSerialNo(res, WalletHistory, "WH|W", {
					user,
					title: "wallet",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}

			var newHistory = new WalletHistory({
				transaction: newTransaction?._id,
				user,
				prevBalance:
					req?.userDomain === "test"
						? wallet?.test_available
						: wallet?.available,
				balance:
					req?.userDomain === "test"
						? wallet?.test_available
						: Number(wallet?.available) - Number(amount),
				usage: "electricity",
				description: `${disco} electricity purchase agent input`,
				amount,
				item_id: wallet_item_id,
				domain: req?.userDomain,
				channel: req?.userAuth,
				case: "manual",
			});

			await newHistory?.save();

			let update =
				req?.userDomain === "test"
					? {
							test_available: Number(wallet?.test_available) - Number(amount),
						}
					: {
							available: Number(wallet?.available) - Number(amount),
						};

			await WalletModel.findOneAndUpdate({ user }, update);

			message = `${disco} ${type?.toLowerCase()} electricty purchase NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} for ${meterNo} successful`;
		}

		if (category === categoryArr[4]) {
			if (Number(numberOfPin) <= 0)
				return ErrorResponse(
					res,
					400,
					"Invalid number of pin(s), kindly double check",
					"numberOfPin"
				);

			let checkId = isValidObjectId(type);
			if (!checkId) return ErrorResponse(res, 400, "Education Plan not found");

			let findThisIn = await EducationPlanModel.findOne({
				_id: type,
				domain: req?.userDomain,
			});

			if (!findThisIn)
				return ErrorResponse(res, 400, "Education Plan not found");
			if (findThisIn?.enabler !== "enable")
				return ErrorResponse(
					res,
					400,
					"This service is currently not available, please try again later",
					"education"
				);

			// @ts-expect-error typing debt: legacy JS, not yet typed
			var findData = await EducationPinModel.find({
					type,
					isBought: false,
					domain: req?.userDomain,
				}),
				newData = findData?.slice(0, Number(numberOfPin)),
				// @ts-expect-error typing debt: legacy JS, not yet typed
				amount =
					req?.user?.privilege === "user"
						? Number(findThisIn?.price)
						: findThisIn?.reseller_price
							? Number(findThisIn?.reseller_price)
							: Number(findThisIn?.price),
				mainAmount = amount * Number(numberOfPin);
			var wallet = await WalletModel.findOne({ user });

			try {
				var item_id = await getSerialNo(res, TransactionModel, "TN|E", {
					user,
					type: "education",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message, "model");
			}
			let resBuy;
			try {
				if (Number(numberOfPin) > findData?.length)
					return ErrorResponse(res, 400, "", "", [
						{
							msg:
								req?.user?.privilege === "agent"
									? `Insuffient exam pin: ${findData?.length} available`
									: "Service currently not available, please try again later",
							param: "numberOfPin",
						},
					]);

				resBuy = {
					data: {
						code: 200,
						reference: `EDUCATION|${findThisIn?.type?.toUpperCase()}|${getUniquePasscode(
							15
						)?.toUpperCase()}`,
						message: "Payment successful",
						pin: [...newData?.map(item => item?.pin)],
					},
				};
				console.log({ education: resBuy?.data });
			} catch (error) {
				let resErr = error.response?.data;
				console.log({ errorAPI: resErr }, "education");
				let er = resErr?.message ? resErr?.message : error?.message;
				return ErrorResponse(
					res,
					400,
					er === "Server Error"
						? "Service currently unavailable, try again later"
						: er,
					"honourworld"
				);
			}

			var newTransaction = new TransactionModel({
				item_id,
				user,
				type: "education",
				properties: {
					amount,
					numberOfPin,
					mainAmount,
					resData: resBuy?.data,
					type: findThisIn?.type,
					pin: resBuy?.data?.pin,
				},
				amount: mainAmount,
				reference: reference ? reference : getUniquePasscode(10),
				statusText: "success",
				description: `${findThisIn?.type} education purchase NGN ${amount} for ${numberOfPin} pin(s) agent input`,
				domain: req?.userDomain,
				channel: req?.userAuth,
				prevBalance:
					req?.userDomain === "test"
						? wallet?.test_available
						: wallet?.available,
				balance:
					req?.userDomain === "test"
						? wallet?.test_available
						: Number(wallet?.available) - Number(mainAmount),
				case: "manual",
			});
			newTransaction?.save();

			try {
				var wallet_item_id = await getSerialNo(res, WalletHistory, "WH|W", {
					user,
					title: "wallet",
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message, "model");
			}

			var newHistory = new WalletHistory({
				transaction: newTransaction?._id,
				user,
				prevBalance:
					req?.userDomain === "test"
						? wallet?.test_available
						: wallet?.available,
				balance:
					req?.userDomain === "test"
						? wallet?.test_available
						: Number(wallet?.available) - Number(mainAmount),
				usage: "education",
				description: "education purchase agent input",
				amount: mainAmount,
				item_id: wallet_item_id,
				domain: req?.userDomain,
				channel: req?.userAuth,
				case: "manual",
			});

			await newHistory?.save();

			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(wallet?.test_available) - Number(mainAmount),
						}
					: {
							available: Number(wallet?.available) - Number(mainAmount),
						};

			await WalletModel.findOneAndUpdate({ user }, update);

			message = `Education purchase NGN ${numberWithCommas(
				Number(amount).toFixed(2)
			)} for ${numberOfPin} pin(s) successful`;
		}

		let sendTrans = await TransactionModel.findById(newTransaction?._id)
			.populate("user", "firstName lastName email telephone")
			.select(`${req?.user?.privilege === "agent" ? "" : "-profit"}`);

		res.json({
			msg: message,
			data: sendTrans,
		});
	} catch (error) {
		console.log(error.message);
		if (newTransaction)
			await TransactionModel.findByIdAndDelete(newTransaction?._id);
		if (newHistory) {
			await WalletHistory.findByIdAndDelete(newHistory?._id);
			let update;
			if (category === categoryArr[0]) {
				update =
					req?.userDomain === "test"
						? {
								test_available: Number(wallet?.test_available) + Number(amount),
							}
						: {
								available: Number(wallet?.available) - Number(amount),
							};
			}

			if (category === categoryArr[1]) {
				update =
					req?.userDomain === "test"
						? {
								test_available:
									Number(wallet?.test_available) + Number(factorPrice),
							}
						: {
								available: Number(wallet?.available) - Number(factorPrice),
							};
			}

			if (category === categoryArr[2]) {
				update =
					req?.userDomain === "test"
						? {
								test_available:
									Number(wallet?.test_available) +
									Number(
										type?.toUpperCase() !== "STARTIMES"
											? findThis?.price
											: amount
									),
							}
						: {
								available:
									Number(wallet?.available) -
									Number(
										type?.toUpperCase() !== "STARTIMES"
											? findThis?.price
											: amount
									),
							};
			}

			if (category === categoryArr[3]) {
				update =
					req?.userDomain === "test"
						? {
								test_available: Number(wallet?.test_available) + Number(amount),
							}
						: {
								available: Number(wallet?.available) - Number(amount),
							};
			}

			if (category === categoryArr[4]) {
				update =
					req?.userDomain === "test"
						? {
								test_available:
									Number(wallet?.test_available) + Number(mainAmount),
							}
						: {
								available: Number(wallet?.available) - Number(mainAmount),
							};
			}
			await WalletModel.findOneAndUpdate({ user }, update);
		}
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteTransaction = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.params;

		let checkId = isValidObjectId(id);
		if (!checkId) return ErrorResponse(res, 400, "Transaction not found");

		let findTrans = await TransactionModel.findById(id);

		if (!findTrans)
			return ErrorResponse(res, 404, "Transaction not found", "id");

		if (req?.user?.privilege !== "agent")
			if (findTrans?.user?.toString() === req?.user?._id?.toString())
				return ErrorResponse(
					res,
					400,
					"Transaction not found for user transaction",
					"id"
				);

		if (findTrans?.status) {
			if (req?.user?.privilege !== "agent")
				return ErrorResponse(
					res,
					404,
					"Transaction was a successful transaction and therefore cannot be deleted",
					"status"
				);
			if (findTrans?.properties?.resData?.code === 200)
				return ErrorResponse(
					res,
					404,
					"Transaction was a successful transaction and therefore cannot be deleted",
					"status"
				);
		}

		if (findTrans?.status)
			if (
				!findTrans?.properties?.resData ||
				findTrans?.properties?.resData?.code === 400
			) {
				let findWallet = await WalletModel.findOne({ user: findTrans?.user });

				let findWallHistory = await WalletHistory.findOne({
					transaction: findTrans?._id,
				});

				try {
					var item_id = await getSerialNo(res, WalletHistory, "WH|R", {
						user: findWallHistory?.user,
						type: findWallHistory?.title,
					});
				} catch (error) {
					console.log({ error: error.message });
					return ErrorResponse(res, 400, error.message, "model");
				}
				var reverseHistory = new WalletHistory({
					user: findTrans?.user,
					amount: findWallHistory?.amount,
					item_id,
					domain: req?.userDomain,
					channel: req?.userAuth,
					usage: findWallHistory?.usage,
					description: `Reversal ${findTrans?.description}`,
					prevBalance: findWallet?.balance,
					balance:
						Number(
							req?.userDomain === "test"
								? findWallet?.test_available
								: findWallet?.available
						) + Number(findWallHistory?.amount),
					type: "credit",
					case: "manual",
				});
				await reverseHistory?.save();

				let update =
					req?.userDomain === "test"
						? {
								test_available:
									Number(findWallet?.test_available) +
									Number(findTrans?.amount),
							}
						: {
								available:
									Number(findWallet?.available) + Number(findTrans?.amount),
							};

				await WalletModel.findOneAndUpdate({ user: findTrans?.user }, update, {
					new: true,
				});
			}

		await TransactionModel.findByIdAndDelete(findTrans?._id);

		await WalletHistory.findOneAndDelete({ transaction: findTrans?._id });

		res.json({
			msg: `Transaction, ${findTrans?.description} deleted successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteMultipleTransaction = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.body;

		if (!Array.isArray(id))
			return ErrorResponse(res, 404, "Transaction id(s) not found", "id");

		if (id?.length === 0)
			return ErrorResponse(res, 404, "Transaction id(s) not found", "id");

		for (let i = 0; i < id.length; i++) {
			let checkId = isValidObjectId(id?.[i]);

			if (checkId) {
				let findTrans = await TransactionModel.findById(id?.[i]);

				if (
					findTrans?.user?.toString() === req?.user?._id?.toString() ||
					req?.user?.privilege === "agent"
				)
					if (findTrans) {
						if (findTrans?.status)
							if (req?.user?.privilege !== "agent")
								if (
									!findTrans?.properties?.resData ||
									findTrans?.properties?.resData?.code === 400
								) {
									let findWallet = await WalletModel.findOne({
										user: findTrans?.user,
									});

									let findWallHistory = await WalletHistory.findOne({
										transaction: findTrans?._id,
									});

									try {
										var item_id = await getSerialNo(
											res,
											TransactionModel,
											"TN|R",
											{
												user: findTrans?.user,
												type: findTrans?.type,
											}
										);
									} catch (error) {
										console.log({ error: error.message });
										return ErrorResponse(res, 400, error.message, "model");
									}

									let reverseHistory = new WalletHistory({
										...findWallHistory,
										description: `Reversal ${findTrans?.description}`,
										prevBalance: findWallHistory?.balance,
										balance:
											Number(findWallHistory?.balance) +
											Number(findWallHistory?.amount),
										item_id,
										type: "credit",
										case: "manual",
									});
									await reverseHistory?.save();

									let update =
										req?.userDomain === "test"
											? {
													test_available:
														Number(findWallet?.test_available) +
														Number(findTrans?.amount),
												}
											: {
													available:
														Number(findWallet?.available) +
														Number(findTrans?.amount),
												};

									await WalletModel.findOneAndUpdate(
										{ user: findTrans?.user },
										update,
										{
											new: true,
										}
									);
								}
						if (
							!findTrans?.properties?.resData ||
							findTrans?.properties?.resData?.code !== 200
						) {
							await TransactionModel.findByIdAndDelete(findTrans?._id);

							await WalletHistory.findOneAndDelete({
								transaction: findTrans?._id,
							});
						}
					}
			}
		}

		res.json({
			msg: `Transaction deleted successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const failTransaction = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.params;

		let checkId = isValidObjectId(id);
		if (!checkId) return ErrorResponse(res, 400, "Transaction not found");

		let findTrans = await TransactionModel.findById(id);

		if (!findTrans)
			return ErrorResponse(res, 404, "Transaction not found", "id");

		if (req?.user?.privilege !== "agent")
			if (findTrans?.user?.toString() === req?.user?._id?.toString())
				return ErrorResponse(
					res,
					400,
					"Transaction not found for user transaction",
					"id"
				);

		if (!findTrans?.status) {
			if (findTrans?.properties?.resData?.code === 300)
				return ErrorResponse(
					res,
					404,
					"Transaction was not a successful transaction",
					"status"
				);
		}
		if (findTrans?.properties?.resData?.code !== 400)
			return ErrorResponse(
				res,
				404,
				"Transaction was not a pending transaction",
				"status"
			);

		if (findTrans?.properties?.resData?.code === 400) {
			await TransactionModel.findByIdAndUpdate(
				findTrans?._id,
				{
					statusText: "failed",
					properties: {
						...findTrans?.properties,
						resData: {
							...findTrans?.properties?.resData,
							code: 300,
						},
					},
					code: 300,
					case: "manual",
				},
				{ new: true }
			);
		}

		res.json({
			msg: `Transaction, ${findTrans?.description} failed successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const failedMultipleTransaction = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.body;

		if (!Array.isArray(id))
			return ErrorResponse(res, 404, "Transaction id(s) not found", "id");

		if (id?.length === 0)
			return ErrorResponse(res, 404, "Transaction id(s) not found", "id");

		for (let i = 0; i < id.length; i++) {
			let checkId = isValidObjectId(id?.[i]);

			if (checkId) {
				let findTrans = await TransactionModel.findById(id?.[i]);

				if (!findTrans?.status) {
					if (findTrans?.properties?.resData?.code === 400)
						await TransactionModel.findByIdAndUpdate(
							findTrans?._id,
							{
								statusText: "failed",
								properties: {
									...findTrans?.properties,
									resData: {
										...findTrans?.properties?.resData,
										code: 300,
									},
								},
								case: "manual",
								code: 300,
							},
							{ new: true }
						);
				}
			}
		}

		res.json({
			msg: `Transaction(s) failed successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const successTransaction = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.params;

		let checkId = isValidObjectId(id);
		if (!checkId) return ErrorResponse(res, 400, "Transaction not found");

		let findTrans = await TransactionModel.findById(id);

		if (!findTrans)
			return ErrorResponse(res, 404, "Transaction not found", "id");

		if (req?.user?.privilege !== "agent")
			if (findTrans?.user?.toString() === req?.user?._id?.toString())
				return ErrorResponse(
					res,
					400,
					"Transaction not found for user transaction",
					"id"
				);

		if (findTrans?.status) {
			if (findTrans?.properties?.resData?.code === 200)
				return ErrorResponse(
					res,
					404,
					"Transaction was a successful transaction",
					"status"
				);
		}

		if (findTrans?.properties?.resData?.code !== 400)
			return ErrorResponse(
				res,
				404,
				"Transaction was not a pending transaction",
				"status"
			);

		if (findTrans?.properties?.resData?.code === 400) {
			let findWallet = await WalletModel.findOne({ user: findTrans?.user });

			let findWallHistory = await WalletHistory.findOne({
				transaction: findTrans?._id,
			});

			await WalletHistory.findByIdAndUpdate(
				findWallHistory?._id,
				{
					prevBalance: Number(findWallet?.available),
					balance: Number(findWallet?.available) - Number(findTrans?.amount),
					case: "manual",
				},
				{ new: true }
			);

			await TransactionModel.findByIdAndUpdate(
				findTrans?._id,
				{
					balance: Number(findWallet?.available) - Number(findTrans?.amount),
					prevBalance: Number(findWallet?.available),
					description: `Reversal ${findTrans?.description}`,
					status: true,
					statusText: "successful",
					properties: {
						...findTrans?.properties,
						resData: {
							...findTrans?.properties?.resData,
							code: 200,
						},
					},
					case: "manual",
					code: 200,
				},
				{ new: true }
			);

			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(findWallet?.test_available) - Number(findTrans?.amount),
						}
					: {
							available:
								Number(findWallet?.available) - Number(findTrans?.amount),
						};

			await WalletModel.findOneAndUpdate({ user: findTrans?.user }, update, {
				new: true,
			});
		}

		res.json({
			msg: `Transaction, ${findTrans?.description} validated successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const successMultipleTransaction = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.body;

		if (!Array.isArray(id))
			return ErrorResponse(res, 404, "Transaction id(s) not found", "id");

		if (id?.length === 0)
			return ErrorResponse(res, 404, "Transaction id(s) not found", "id");

		for (let i = 0; i < id.length; i++) {
			let checkId = isValidObjectId(id?.[i]);

			if (checkId) {
				let findTrans = await TransactionModel.findById(id?.[i]);
				if (findTrans) {
					if (
						!findTrans?.status &&
						findTrans?.properties?.resData?.code === 400
					) {
						let findWallet = await WalletModel.findOne({
							user: findTrans?.user,
						});

						let findWallHistory = await WalletHistory.findOne({
							transaction: findTrans?._id,
						});

						await WalletHistory.findByIdAndUpdate(
							findWallHistory?._id,
							{
								prevBalance: Number(findWallet?.available),
								balance:
									Number(findWallet?.available) - Number(findTrans?.amount),
								case: "manual",
							},
							{ new: true }
						);

						await TransactionModel.findByIdAndUpdate(
							findTrans?._id,
							{
								balance:
									Number(findWallet?.available) - Number(findTrans?.amount),
								prevBalance: Number(findWallet?.available),
								description: `Reversal ${findTrans?.description}`,
								status: true,
								statusText: "successful",
								properties: {
									...findTrans?.properties,
									resData: {
										...findTrans?.properties?.resData,
										code: 200,
									},
								},
								case: "manual",
								code: 200,
							},
							{ new: true }
						);

						let update =
							req?.userDomain === "test"
								? {
										test_available:
											Number(findWallet?.test_available) -
											Number(findTrans?.amount),
									}
								: {
										available:
											Number(findWallet?.available) - Number(findTrans?.amount),
									};

						await WalletModel.findOneAndUpdate(
							{ user: findTrans?.user },
							update,
							{
								new: true,
							}
						);
					}
				}
			}
		}

		res.json({
			msg: `Transaction(s) validated successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getTransactionsStat = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let { year } = req?.query;

		if (!year) year = moment().format("YYYY");

		let finder: any = {
				status: true,
				code: 200,
				domain: "live",
			},
			nFind = [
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
					...finder,
					type: "data",
				},
			},
			mFindAirtime: any = {
				$match: {
					...finder,
					type: "airtime",
				},
			},
			mFindElectricity: any = {
				$match: {
					...finder,
					type: "electricity",
				},
			},
			mFindCables: any = {
				$match: {
					...finder,
					type: "cables",
				},
			},
			mFindBiz: any = {
				$match: {
					...finder,
					type: "biz",
				},
			},
			find1F = [mFindElectricity, ...nFind],
			find2F = [mFindElectricity, ...nFindDaily],
			find3F = [mFindElectricity, ...nFindWeekly],
			find1M = [mFind, ...nFind],
			find2M = [mFind, ...nFindDaily],
			find3M = [mFind, ...nFindWeekly],
			find1P = [mFindAirtime, ...nFind],
			find2P = [mFindAirtime, ...nFindDaily],
			find3P = [mFindAirtime, ...nFindWeekly],
			find1B = [mFindCables, ...nFind],
			find2B = [mFindCables, ...nFindDaily],
			find3B = [mFindCables, ...nFindWeekly],
			find1I = [mFindBiz, ...nFind],
			find2I = [mFindBiz, ...nFindDaily],
			find3I = [mFindBiz, ...nFindWeekly];

		let dash1Electricity = await TransactionModel.aggregate(find1F),
			dash2Electricity = await TransactionModel.aggregate(find2F),
			dash3Electricity = await TransactionModel.aggregate(find3F),
			dash1Data = await TransactionModel.aggregate(find1M),
			dash2Data = await TransactionModel.aggregate(find2M),
			dash3Data = await TransactionModel.aggregate(find3M),
			dash1Airtime = await TransactionModel.aggregate(find1P),
			dash2Airtime = await TransactionModel.aggregate(find2P),
			dash3Airtime = await TransactionModel.aggregate(find3P),
			dash1Cables = await TransactionModel.aggregate(find1B),
			dash2Cables = await TransactionModel.aggregate(find2B),
			dash3Cables = await TransactionModel.aggregate(find3B),
			dash1Biz = await TransactionModel.aggregate(find1I),
			dash2Biz = await TransactionModel.aggregate(find2I),
			dash3Biz = await TransactionModel.aggregate(find3I);

		let daily = [],
			weekly = [],
			monthly = [];

		for (let m = 1; m < 13; m++) {
			let findElectricityMonthly = dash1Electricity?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findDataMonthly = dash1Data?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findAirtimeMonthly = dash1Airtime?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findCablesMonthly = dash1Cables?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findBizMonthly = dash1Biz?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			monthly?.push({
				month: m,
				dataCount: findDataMonthly?.count ? findDataMonthly?.count : 0,
				dataTotal: findDataMonthly?.total ? findDataMonthly?.total : 0,
				electricityCount: findElectricityMonthly?.count
					? findElectricityMonthly?.count
					: 0,
				electricityTotal: findElectricityMonthly?.total
					? findElectricityMonthly?.total
					: 0,
				airtimeCount: findAirtimeMonthly?.count ? findAirtimeMonthly?.count : 0,
				airtimeTotal: findAirtimeMonthly?.total ? findAirtimeMonthly?.total : 0,
				cablesCount: findCablesMonthly?.count ? findCablesMonthly?.count : 0,
				cablesTotal: findCablesMonthly?.total ? findCablesMonthly?.total : 0,
				bizCount: findBizMonthly?.count ? findBizMonthly?.count : 0,
				bizTotal: findBizMonthly?.total ? findBizMonthly?.total : 0,
			});
		}
		for (let w = 1; w < 53; w++) {
			let findElectricityWeekly = dash3Electricity?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findDataWeekly = dash3Data?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findAirtimeWeekly = dash3Airtime?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findCablesWeekly = dash3Cables?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findBizWeekly = dash3Biz?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);
			weekly?.push({
				week: w,
				dataCount: findDataWeekly?.count ? findDataWeekly?.count : 0,
				dataTotal: findDataWeekly?.total ? findDataWeekly?.total : 0,
				electricityCount: findElectricityWeekly?.count
					? findElectricityWeekly?.count
					: 0,
				electricityTotal: findElectricityWeekly?.total
					? findElectricityWeekly?.total
					: 0,
				airtimeCount: findAirtimeWeekly?.count ? findAirtimeWeekly?.count : 0,
				airtimeTotal: findAirtimeWeekly?.total ? findAirtimeWeekly?.total : 0,
				cablesCount: findCablesWeekly?.count ? findCablesWeekly?.count : 0,
				cablesTotal: findCablesWeekly?.total ? findCablesWeekly?.total : 0,
				bizCount: findBizWeekly?.count ? findBizWeekly?.count : 0,
				bizTotal: findBizWeekly?.total ? findBizWeekly?.total : 0,
			});
		}
		for (let d = 1; d < 367; d++) {
			let findElectricityDaily = dash2Electricity?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findDataDaily = dash2Data?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findAirtimeDaily = dash2Airtime?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findCablesDaily = dash2Cables?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			let findBizDaily = dash2Biz?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			daily?.push({
				day: d,
				dataCount: findDataDaily?.count ? findDataDaily?.count : 0,
				dataTotal: findDataDaily?.total ? findDataDaily?.total : 0,
				electricityCount: findElectricityDaily?.count
					? findElectricityDaily?.count
					: 0,
				electricityTotal: findElectricityDaily?.total
					? findElectricityDaily?.total
					: 0,
				airtimeCount: findAirtimeDaily?.count ? findAirtimeDaily?.count : 0,
				airtimeTotal: findAirtimeDaily?.total ? findAirtimeDaily?.total : 0,
				cablesCount: findCablesDaily?.count ? findCablesDaily?.count : 0,
				cablesTotal: findCablesDaily?.total ? findCablesDaily?.total : 0,
				bizCount: findBizDaily?.count ? findBizDaily?.count : 0,
				bizTotal: findBizDaily?.total ? findBizDaily?.total : 0,
			});
		}

		let main: any = {
			msg: "Transaction statistics successfully retrieved",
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

export const findTransactionsStat = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { year } = req?.query,
			{ type, network, category } = req?.body;

		if (!year) year = moment().format("YYYY");

		let finder: any = {
			status: true,
			code: 200,
			domain: "live",
		};

		// if (provider)
		// 	finder = { ...finder, provider: { $regex: provider, $options: "i" } };
		if (type) finder = { ...finder, type: { $regex: type, $options: "i" } };
		if (category)
			finder = {
				...finder,
				transactionType: { $regex: category, $options: "i" },
			};
		if (network)
			finder = {
				...finder,
				"properties.network": { $regex: network, $options: "i" },
			};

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
					...finder,
				},
			},
			find1M = [mFind, ...nFind],
			find2M = [mFind, ...nFindDaily],
			find3M = [mFind, ...nFindWeekly];

		let dash1Data = await TransactionModel.aggregate(find1M),
			dash2Data = await TransactionModel.aggregate(find2M),
			dash3Data = await TransactionModel.aggregate(find3M);

		let daily = [],
			weekly = [],
			monthly = [];

		for (let m = 1; m < 13; m++) {
			let findDataMonthly = dash1Data?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			monthly?.push({
				month: m,
				dataCount: findDataMonthly?.count ? findDataMonthly?.count : 0,
				dataTotal: findDataMonthly?.total ? findDataMonthly?.total : 0,
			});
		}
		for (let w = 1; w < 53; w++) {
			let findDataWeekly = dash3Data?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);

			weekly?.push({
				week: w,
				dataCount: findDataWeekly?.count ? findDataWeekly?.count : 0,
				dataTotal: findDataWeekly?.total ? findDataWeekly?.total : 0,
			});
		}
		for (let d = 1; d < 367; d++) {
			let findDataDaily = dash2Data?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			daily?.push({
				day: d,
				dataCount: findDataDaily?.count ? findDataDaily?.count : 0,
				dataTotal: findDataDaily?.total ? findDataDaily?.total : 0,
			});
		}

		let main: any = {
			msg: "Transaction statistics successfully retrieved",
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

export const getDataTransactionsStat = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { year } = req?.query,
			{ network, category } = req?.body;

		if (!year) year = moment().format("YYYY");

		let finder: any = {
			status: true,
			code: 200,
			domain: "live",
			type: "data",
		};

		if (category)
			finder = {
				...finder,
				transactionType: { $regex: category, $options: "i" },
			};
		if (network)
			finder = {
				...finder,
				"properties.network": { $regex: network, $options: "i" },
			};

		let nFind = [
				{
					$group: {
						_id: {
							month: { $month: { date: "$createdAt", timezone: "+01" } },
							year: { $year: { date: "$createdAt", timezone: "+01" } },
						},
						total: { $sum: "$profit" },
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
						total: { $sum: "$profit" },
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
						total: { $sum: "$profit" },
						count: { $sum: 1 },
					},
				},
			],
			mFind: any = {
				$match: {
					...finder,
				},
			},
			find1M = [mFind, ...nFind],
			find2M = [mFind, ...nFindDaily],
			find3M = [mFind, ...nFindWeekly];

		let dash1Data = await TransactionModel.aggregate(find1M),
			dash2Data = await TransactionModel.aggregate(find2M),
			dash3Data = await TransactionModel.aggregate(find3M);

		let daily = [],
			weekly = [],
			monthly = [];

		for (let m = 1; m < 13; m++) {
			let findDataMonthly = dash1Data?.find(
				item =>
					item?._id?.month?.toString() === m?.toString() &&
					item?._id?.year?.toString() === year
			);
			monthly?.push({
				month: m,
				dataCount: findDataMonthly?.count ? findDataMonthly?.count : 0,
				dataTotal: findDataMonthly?.total ? findDataMonthly?.total : 0,
			});
		}
		for (let w = 1; w < 53; w++) {
			let findDataWeekly = dash3Data?.find(
				item =>
					item?._id?.week?.toString() === w?.toString() &&
					item?._id?.year?.toString() === year
			);

			weekly?.push({
				week: w,
				dataCount: findDataWeekly?.count ? findDataWeekly?.count : 0,
				dataTotal: findDataWeekly?.total ? findDataWeekly?.total : 0,
			});
		}
		for (let d = 1; d < 367; d++) {
			let findDataDaily = dash2Data?.find(
				item =>
					item?._id?.day?.toString() === d?.toString() &&
					item?._id?.year?.toString() === year
			);
			daily?.push({
				day: d,
				dataCount: findDataDaily?.count ? findDataDaily?.count : 0,
				dataTotal: findDataDaily?.total ? findDataDaily?.total : 0,
			});
		}

		let main: any = {
			msg: "Data transaction statistics successfully retrieved",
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

export const manageTransactionWebhook = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let hash = crypto
			.createHmac("sha512", process.env?.PROVIDER_API_KEY)
			.update(JSON.stringify(req.body))
			.digest("hex");
		let data = req?.body;
		console.log({ data }, "webhook-transaction");

		if (hash !== req.headers["x-webhook-signature"]) {
			return ErrorResponse(res, 400, "Invalid signature");
		}
		let findTrans = await TransactionModel.findOne({
			reference: data?.reference,
		});
		if (!findTrans) return ErrorResponse(res, 400, "Transaction not found");
		console.log({ findTrans });
		if (findTrans?.code?.toString() === data?.code?.toString())
			return res.json({ msg: "Viola" });

		if (
			findTrans?.code?.toString() === "200" &&
			data?.code?.toString() !== "200"
		) {
			await TransactionModel.findByIdAndUpdate(findTrans?._id, {
				statusText: data?.message || "failed",
				properties: {
					...findTrans?.properties,
					resData: data,
				},
				code: data?.code || 300,
				case: "webhook",
				status: false,
			});
			let findWallet = await WalletModel.findOne({ user: findTrans?.user });

			let findWallHistory = await WalletHistory.findOne({
				transaction: findTrans?._id,
			});

			await WalletHistory.findByIdAndUpdate(
				findWallHistory?._id,
				{
					prevBalance: Number(findWallet?.available),
					balance: Number(findWallet?.available) + Number(findTrans?.amount),
					case: "webhook",
					type: "credit",
				},
				{ new: true }
			);
			let update: any = {
				available: Number(findWallet?.available) + Number(findTrans?.amount),
			};

			await WalletModel.findOneAndUpdate({ user: findTrans?.user }, update);
		}

		if (
			findTrans?.code?.toString() !== "200" &&
			data?.code?.toString() === "200"
		) {
			await TransactionModel.findByIdAndUpdate(findTrans?._id, {
				statusText: data?.message || "successful",
				properties: {
					...findTrans?.properties,
					resData: data,
				},
				code: data?.code || 200,
				case: "webhook",
				status: true,
			});
			if (data?.data_pin)
				await TransactionModel.findByIdAndUpdate(findTrans?._id, {
					properties: {
						...findTrans?.properties,
						data_pin: data?.data_pin,
					},
				});
			if (data?.token)
				await TransactionModel.findByIdAndUpdate(findTrans?._id, {
					properties: {
						...findTrans?.properties,
						token: data?.token,
					},
				});
			if (data?.unit)
				await TransactionModel.findByIdAndUpdate(findTrans?._id, {
					properties: {
						...findTrans?.properties,
						unit: data?.unit,
					},
				});
			if (data?.voucher)
				await TransactionModel.findByIdAndUpdate(findTrans?._id, {
					properties: {
						...findTrans?.properties,
						voucher: data?.voucher,
					},
				});
			let findWallet = await WalletModel.findOne({ user: findTrans?.user });

			let findWallHistory = await WalletHistory.findOne({
				transaction: findTrans?._id,
			});

			await WalletHistory.findByIdAndUpdate(
				findWallHistory?._id,
				{
					prevBalance: Number(findWallet?.available),
					balance: Number(findWallet?.available) - Number(findTrans?.amount),
					case: "webhook",
					type: "debit",
				},
				{ new: true }
			);
			let update: any = {
				available: Number(findWallet?.available) - Number(findTrans?.amount),
			};

			await WalletModel.findOneAndUpdate({ user: findTrans?.user }, update);
		}

		if (
			findTrans?.code?.toString() !== "200" &&
			data?.code?.toString() !== "200"
		) {
			await TransactionModel.findByIdAndUpdate(findTrans?._id, {
				statusText: data?.message || "failed",
				properties: {
					...findTrans?.properties,
					resData: data,
				},
				code: data?.code || 300,
				case: "webhook",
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

export const manageWebhookCalls = async (user, transaction) => {
	let userFind = await UserModel.findById(user),
		userApi = await ApikeyModel.findOne({ user }),
		findTrans = await TransactionModel.findOne({
			channel: "api",
			_id: transaction,
		});

	if (findTrans && userApi?.webhook && userFind) {
		let findWebook = await WebhookModel.findOne({ user, transaction });
		if (!findWebook) {
			findWebook = new WebhookModel({
				user,
				transaction,
			});
			await findWebook?.save();
		}
		let body: any = {
			code: findTrans?.code,
			type: findTrans?.type,
			reference: findTrans?.item_id,
			description: findTrans?.description,
			message: findTrans?.statusText,
		};
		if (findTrans?.properties?.data_pin)
			body = { ...body, data_pin: findTrans?.properties?.data_pin };
		if (findTrans?.properties?.token)
			body = { ...body, token: findTrans?.properties?.token };
		if (findTrans?.properties?.unit)
			body = { ...body, unit: findTrans?.properties?.unit };

		let hash = crypto
			.createHmac("sha512", userApi?.live_key)
			.update(JSON.stringify(body))
			.digest("hex");

		try {
			let resp = await axios.post(userApi?.webhook, body, {
				headers: {
					[`x-webhook-signature`]: hash,
				},
			});

			await WebhookModel.findByIdAndUpdate(findWebook?._id, {
				attempt: findWebook?.attempt + 1,
				code: resp?.status,
				response: resp?.data,
			});
		} catch (error) {
			await WebhookModel.findByIdAndUpdate(findWebook?._id, {
				attempt: findWebook?.attempt + 1,
				code: error?.response?.status || 400,
				response: error?.response?.data,
			});
		}
	}
};

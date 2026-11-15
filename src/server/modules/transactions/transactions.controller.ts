import type { ApiRequest, ApiResponse, NextFn } from "../../http/types";
import {
	applyProviderUpdate,
	confirmPending,
	deleteTransaction as removeTransaction,
	recordManualTransaction,
} from "./transactions.service";
import { transactionRepository } from "../../repositories/transaction.repository";
import { purchaseContextOf } from "../../lib/request-context";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import { APIfeatures, ErrorResponse, pagination } from "../../lib/api-helpers";
import TransactionModel from "../../models/transaction.model";
import UserModel from "../../models/user.model";
import axios from "axios";
import moment from "moment";
import { hmacSha512, rawBodyOf, signatureValid } from "../../lib/webhook";
import { dayRangeFor } from "../../lib/date-range";
import { client } from "../../lib/cache";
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
				const range = dayRangeFor(String(streamline));
				if (range)
					find = {
						...find,
						createdAt: { $gte: range.from, $lt: range.to },
					};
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

		const { transaction, message } = await recordManualTransaction(
			purchaseContextOf(req),
			req?.body,
			id => !!isValidObjectId(id)
		);
		const sendTrans = await transactionRepository.findForDisplay(
			transaction?._id,
			req?.user?.privilege !== "agent"
		);
		res.json({ msg: message, data: sendTrans });
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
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
		// charged but never delivered (no provider answer, or still pending): the money goes back
		const refund =
			!!findTrans?.status &&
			(!findTrans?.properties?.resData ||
				findTrans?.properties?.resData?.code === 400);
		const deleted = await removeTransaction(
			purchaseContextOf(req),
			findTrans,
			refund
		);
		if (!deleted) return ErrorResponse(res, 404, "Transaction not found", "id");
		res.json({
			msg: `Transaction, ${findTrans?.description} deleted successfully`,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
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
			if (!isValidObjectId(id?.[i])) continue;
			const findTrans = await TransactionModel.findById(id?.[i]);
			if (!findTrans) continue;
			if (
				findTrans?.user?.toString() !== req?.user?._id?.toString() &&
				req?.user?.privilege !== "agent"
			)
				continue;
			// a delivered transaction is kept; anything else goes, and is refunded if it had been charged
			const resData = findTrans?.properties?.resData;
			if (resData && resData?.code === 200) continue;
			const refund = !!findTrans?.status && (!resData || resData?.code === 400);
			await removeTransaction(purchaseContextOf(req), findTrans, refund);
		}
		res.json({
			msg: `Transaction deleted successfully`,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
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
		// only a pending transaction (the provider's code 400) can be confirmed, and only once
		if (
			findTrans?.properties?.resData?.code !== 400 ||
			!(await confirmPending(findTrans))
		)
			return ErrorResponse(
				res,
				404,
				"Transaction was not a pending transaction",
				"status"
			);
		res.json({
			msg: `Transaction, ${findTrans?.description} validated successfully`,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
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
			if (!isValidObjectId(id?.[i])) continue;
			const findTrans = await TransactionModel.findById(id?.[i]);
			if (
				findTrans &&
				!findTrans?.status &&
				findTrans?.properties?.resData?.code === 400
			)
				await confirmPending(findTrans, true);
		}
		res.json({
			msg: `Transaction(s) validated successfully`,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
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
		const providerKey = process.env?.PROVIDER_API_KEY;
		let hash = providerKey ? hmacSha512(providerKey, rawBodyOf(req)) : "";
		let data = req?.body;
		console.log({ data }, "webhook-transaction");
		if (!signatureValid(hash, req.headers["x-webhook-signature"])) {
			return ErrorResponse(res, 400, "Invalid signature");
		}
		let findTrans = await transactionRepository.findByReference(
			data?.reference
		);
		if (!findTrans) return ErrorResponse(res, 400, "Transaction not found");
		await applyProviderUpdate(findTrans, data);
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

		// serialise once: the signature is over exactly the bytes that are sent
		const payload = JSON.stringify(body);
		let hash = hmacSha512(userApi?.live_key, payload);

		try {
			let resp = await axios.post(userApi?.webhook, payload, {
				headers: {
					"content-type": "application/json",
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

import { isCharged, isInFlight } from "../../lib/transaction-money";
import { log } from "../../lib/logger";
import type { ApiRequest, ApiResponse, NextFn } from "../../http/types";
import {
	applyProviderUpdate,
	confirmPending,
	failPending,
	deleteTransaction as removeTransaction,
	recordManualTransaction,
} from "./transactions.service";
import {
	transactionRepository,
	type TransactionCriteria,
} from "../../repositories/transaction.repository";
import { userRepository } from "../../repositories/user.repository";
import { apiKeyRepository } from "../../repositories/api-key.repository";
import { webhookRepository } from "../../repositories/webhook.repository";
import { purchaseContextOf } from "../../lib/request-context";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import { ErrorResponse, pagination } from "../../lib/api-helpers";
import axios from "axios";
import moment from "moment";
import { hmacSha512, rawBodyOf, signatureValid } from "../../lib/webhook";
import { dayRangeFor, reportRange } from "../../lib/date-range";
import { recordAction } from "../../services/activity-log";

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

		let criteria: TransactionCriteria = { domain: req?.userDomain };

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

		// ISS-0047: `user` (whose transactions) is for agents. Anyone else may name only themselves; asking for
		// somebody else's list is refused, not quietly answered with their own.
		if (
			user &&
			req?.user?.privilege !== "agent" &&
			String(user) !== String(req?.user?._id)
		)
			return ErrorResponse(
				res,
				403,
				"Only an agent can list another person's transactions",
				"user"
			);

		if (streamline) {
			if (
				streamline === "day" ||
				streamline === "month" ||
				streamline === "week"
			) {
				let today = moment();
				criteria.since = today
					.startOf(streamline)
					.subtract(1, "hour")
					.toISOString();
			}
		}

		if (type && type === "all") {
			if (req?.user?.privilege !== "agent") {
				criteria.user = req?.user?._id;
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
			criteria.user = req?.user?._id;
			req.query = {
				...req?.query,
				limit: req?.query?.limit ? req?.query?.limit : 200,
			};
		}
		console.log({ query: req?.query });
		if (type && type !== "all") {
			if (!user) {
				criteria.type = type;
			} else {
				let checkId = isValidObjectId(user);

				if (!checkId) return ErrorResponse(res, 404, "User not found", "user");
				let checkUser = await userRepository.findById(user);
				if (!checkUser)
					return ErrorResponse(res, 404, "User not found", "user");
				criteria.user = user;
			}
		}

		if (category && category?.length > 0) criteria.categoryLike = category;
		if (caseType && caseType?.length > 0) criteria.typeLike = caseType;
		if (network && network?.length > 0) criteria.networkLike = network;
		if (status && Number(status)) criteria.code = Number(status);
		if (search && search?.length > 0) criteria.search = search;

		let { data, total } = await transactionRepository.pageOf(
			criteria,
			req?.query,
			req?.user?.privilege === "agent"
		);

		let paginate = pagination(
			total,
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
		let criteria: TransactionCriteria = { domain: req?.userDomain },
			{ type, search, streamline, category, network, status, caseType } =
				req.query;

		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 300,
		};

		if (type === "all") {
			criteria.user = req?.user?._id;
		} else {
			criteria.type = "data";
			criteria.delivered = true;
		}

		if (streamline) {
			if (
				streamline === "day" ||
				streamline === "month" ||
				streamline === "week"
			) {
				let today = moment();
				criteria.since = today
					.startOf(streamline)
					.subtract(1, "hour")
					.toISOString();
			} else {
				const range = dayRangeFor(String(streamline));
				if (range) {
					criteria.since = range.from;
					criteria.before = range.to;
				}
			}
		}

		if (category && category?.length > 0) criteria.categoryLike = category;
		if (caseType && caseType?.length > 0) criteria.typeLike = caseType;
		if (network && network?.length > 0) criteria.networkLike = network;
		if (status && Number(status)) criteria.code = Number(status);
		if (search && search?.length > 0) criteria.search = search;

		let { data, total } = await transactionRepository.pageOf(
			criteria,
			req?.query,
			req?.user?.privilege === "agent"
		);

		let paginate = pagination(
			total,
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

/** A purchase the provider is still being asked about is not settled by hand. */
const stillProcessing = (res: ApiResponse) =>
	ErrorResponse(
		res,
		409,
		"This purchase is still being processed, try again in a minute",
		"status"
	);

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
		let findTrans = await transactionRepository.findById(id);
		if (!findTrans)
			return ErrorResponse(res, 404, "Transaction not found", "id");
		// ISS-0047: a customer may act only on their own transaction (this check used to be the wrong way
		// round). Somebody else's is answered exactly like one that does not exist.
		if (req?.user?.privilege !== "agent")
			if (findTrans?.user?.toString() !== req?.user?._id?.toString())
				return ErrorResponse(res, 404, "Transaction not found", "id");
		if (isInFlight(findTrans)) return stillProcessing(res);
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
			isCharged(findTrans) &&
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

/**
 * What to say after doing something to several transactions. Those that are settled, gone or still with the provider
 * are left alone, so say how many were done, and refuse when none was (ISS-0086).
 */
/** Settling a pending purchase decides whether the customer is refunded, so the record says who decided. */
const recordSettled = (
	req: ApiRequest,
	trans: any,
	outcome: "validated" | "failed"
) =>
	recordAction(req, {
		message: `${outcome} pending transaction ${trans?.item_id ?? ""} (${trans?.amount})`,
		reference: trans?._id,
		IdPath: "Transaction",
	});

const respondForSeveral = (
	res: ApiResponse,
	done: number,
	asked: number,
	verb: string,
	allDone: string
) => {
	const why = "already settled, no longer there or still with the provider";
	if (done === 0)
		return ErrorResponse(
			res,
			400,
			`No transaction was ${verb}: they are ${why}`,
			"id"
		);
	res.json({
		msg:
			done === asked
				? allDone
				: `${done} of ${asked} transactions ${verb}. The others are ${why}`,
	});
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
		let done = 0;
		for (let i = 0; i < id.length; i++) {
			if (!isValidObjectId(id?.[i])) continue;
			const findTrans = await transactionRepository.findById(id?.[i]);
			if (!findTrans) continue;
			if (
				findTrans?.user?.toString() !== req?.user?._id?.toString() &&
				req?.user?.privilege !== "agent"
			)
				continue;
			// a delivered transaction is kept; anything else goes, and is refunded if it had been charged
			const resData = findTrans?.properties?.resData;
			if (resData && resData?.code === 200) continue;
			const refund =
				isCharged(findTrans) && (!resData || resData?.code === 400);
			if (await removeTransaction(purchaseContextOf(req), findTrans, refund))
				done++;
		}
		respondForSeveral(
			res,
			done,
			id.length,
			"deleted",
			"Transaction deleted successfully"
		);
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

		let findTrans = await transactionRepository.findById(id);

		if (!findTrans)
			return ErrorResponse(res, 404, "Transaction not found", "id");

		// ISS-0047: a customer may act only on their own transaction (this check used to be the wrong way
		// round). Somebody else's is answered exactly like one that does not exist.
		if (req?.user?.privilege !== "agent")
			if (findTrans?.user?.toString() !== req?.user?._id?.toString())
				return ErrorResponse(res, 404, "Transaction not found", "id");
		if (isInFlight(findTrans)) return stillProcessing(res);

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

		// only a pending transaction can be failed, and only once; a person who had paid is refunded
		if (!(await failPending(findTrans)))
			return ErrorResponse(
				res,
				404,
				"Transaction was not a pending transaction",
				"status"
			);

		await recordSettled(req, findTrans, "failed");
		res.json({
			msg: `Transaction, ${findTrans?.description} failed successfully`,
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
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

		let done = 0;
		for (let i = 0; i < id.length; i++) {
			let checkId = isValidObjectId(id?.[i]);

			if (checkId) {
				let findTrans = await transactionRepository.findById(id?.[i]);

				if (
					findTrans?.properties?.resData?.code === 400 &&
					(await failPending(findTrans))
				) {
					done++;
					await recordSettled(req, findTrans, "failed");
				}
			}
		}

		respondForSeveral(
			res,
			done,
			id.length,
			"failed",
			"Transaction(s) failed successfully"
		);
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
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
		let findTrans = await transactionRepository.findById(id);
		if (!findTrans)
			return ErrorResponse(res, 404, "Transaction not found", "id");
		// ISS-0047: a customer may act only on their own transaction (this check used to be the wrong way
		// round). Somebody else's is answered exactly like one that does not exist.
		if (req?.user?.privilege !== "agent")
			if (findTrans?.user?.toString() !== req?.user?._id?.toString())
				return ErrorResponse(res, 404, "Transaction not found", "id");
		if (isInFlight(findTrans)) return stillProcessing(res);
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
		await recordSettled(req, findTrans, "validated");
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
		let done = 0;
		for (let i = 0; i < id.length; i++) {
			if (!isValidObjectId(id?.[i])) continue;
			const findTrans = await transactionRepository.findById(id?.[i]);
			if (
				findTrans?.properties?.resData?.code === 400 &&
				(await confirmPending(findTrans))
			) {
				done++;
				await recordSettled(req, findTrans, "validated");
			}
		}
		respondForSeveral(
			res,
			done,
			id.length,
			"validated",
			"Transaction(s) validated successfully"
		);
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

/**
 * What was sold in one day, month or year: the totals, the same split by kind of product, and the sales themselves a
 * page at a time. A sale is a completed live purchase, as in every other statistic; the totals and the list are asked
 * with one condition, so they always agree. The day is the one the purchase was made on, by the Nigerian clock.
 */
export const getSalesReport = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		const errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({ error: errors.array() });

		const { period, date, page = 1, limit = 10 } = req.query;
		const range = reportRange(period, date);
		if (!range)
			return ErrorResponse(
				res,
				400,
				"That is not a date in the calendar",
				"date"
			);

		const sales: TransactionCriteria = {
			domain: "live",
			delivered: true,
			since: range.from,
			before: range.to,
		};
		const [byType, { data, total }] = await Promise.all([
			transactionRepository.totalsByType(sales),
			transactionRepository.pageOf(sales, { page, limit }, true),
		]);
		const sum = (field: "count" | "amount" | "profit") =>
			Math.round(byType.reduce((all, row) => all + row[field], 0) * 100) / 100;

		res.json({
			data,
			paginate: pagination(total, page, limit, data.length),
			summary: {
				period,
				date,
				...range,
				count: sum("count"),
				amount: sum("amount"),
				profit: sum("profit"),
				byType,
			},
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

		const totalsOf = (type: string) =>
			transactionRepository.periodTotals({ type });
		const [electricity, data, airtime, cables, biz] = await Promise.all(
			["electricity", "data", "airtime", "cables", "biz"].map(totalsOf)
		);
		let dash1Electricity = electricity.monthly,
			dash2Electricity = electricity.daily,
			dash3Electricity = electricity.weekly,
			dash1Data = data.monthly,
			dash2Data = data.daily,
			dash3Data = data.weekly,
			dash1Airtime = airtime.monthly,
			dash2Airtime = airtime.daily,
			dash3Airtime = airtime.weekly,
			dash1Cables = cables.monthly,
			dash2Cables = cables.daily,
			dash3Cables = cables.weekly,
			dash1Biz = biz.monthly,
			dash2Biz = biz.daily,
			dash3Biz = biz.weekly;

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

		let {
			monthly: dash1Data,
			daily: dash2Data,
			weekly: dash3Data,
		} = await transactionRepository.periodTotals({
			typeLike: type,
			categoryLike: category,
			networkLike: network,
		});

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

		let {
			monthly: dash1Data,
			daily: dash2Data,
			weekly: dash3Data,
		} = await transactionRepository.periodTotals(
			{ type: "data", categoryLike: category, networkLike: network },
			"profit"
		);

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
		if (!signatureValid(hash, req.headers["x-webhook-signature"])) {
			return ErrorResponse(res, 400, "Invalid signature");
		}
		// which order and how it ended, never its token or PINs (ISS-0072)
		log("info", "provider.webhook", {
			reference: data?.reference,
			code: data?.code,
		});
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
	let userFind = await userRepository.findById(user),
		userApi = await apiKeyRepository.findForUser(user),
		findTrans = await transactionRepository.findApiTransaction(transaction);

	if (findTrans && userApi?.webhook && userFind) {
		let findWebook = await webhookRepository.forTransaction(user, transaction);
		if (!findWebook) {
			findWebook = await webhookRepository.create(user, transaction);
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

			await webhookRepository.recordAttempt(findWebook?._id, {
				attempt: findWebook?.attempt + 1,
				code: resp?.status,
				response: resp?.data,
			});
		} catch (error) {
			await webhookRepository.recordAttempt(findWebook?._id, {
				attempt: findWebook?.attempt + 1,
				code: error?.response?.status || 400,
				response: error?.response?.data,
			});
		}
	}
};

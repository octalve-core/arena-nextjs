import type { ApiRequest, ApiResponse } from "../../http/types";
import { purchaseData } from "./data.service";
import { requireService } from "../../services/purchase.service";
import { purchaseContextOf } from "../../lib/request-context";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import { nextSerialNo } from "../../lib/serial";
import axios from "axios";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import { ErrorResponse, numberWithCommas } from "../../lib/api-helpers";
import { dataPlanRepository } from "../../repositories/data-plan.repository";

import { fieldsOf } from "../../repositories/plain";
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

		let totalData = await dataPlanRepository.listFor(
				req?.user?.privilege === "agent"
			),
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
					...fieldsOf(totalData?.[i]),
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

		let findInPlan = await dataPlanRepository.findByNetworkAndPlan(
			network,
			planId
		);

		if (findInPlan)
			return ErrorResponse(
				res,
				400,
				"Data Plan with same network and plan type exist, please update the price value if you want to",
				["network", "planId"]
			);

		let newData = await dataPlanRepository.create({
			network,
			price,
			planId,
			reseller_price,
			topuser_price,
		});

		res.json({
			msg: "Data plan successfully created",
			data: {
				...findThis,
				...fieldsOf(newData),
				provider_price: findThis?.price,
			},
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
		const usecase = await requireService("data");
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { network, planId, phone, pin } = req.body;
		const { transaction, itemId, providerData, price, plan } =
			await purchaseData(
				purchaseContextOf(req),
				{ network, planId, phone, pin },
				usecase
			);

		res.json({
			msg: `${network} Data purchase NGN ${numberWithCommas(
				Number(price).toFixed(2)
			)} for ${phone?.split(" ")?.join("")} | ${plan?.validity} | ${
				plan?.allowance
			} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: providerData?.data?.code ? providerData?.data?.code : 200,
							reference: itemId,
							description: transaction?.description,
							type: transaction?.type,
							message: providerData?.data?.message,
						}
					: { ...fieldsOf(transaction), user: req?.user },
		});
	} catch (error) {
		if (error instanceof ServiceError) return respondServiceError(res, error);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

/** Kept for the controllers not yet moved to services: answers the request itself on failure, as before. */
export const getSerialNo = async (res, model, category, deepRoot) => {
	try {
		return await nextSerialNo(model, category, deepRoot);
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

		let findThisIn = await dataPlanRepository.findById(id);

		if (!findThisIn) return ErrorResponse(res, 400, "Data Plan not found");

		await dataPlanRepository.update(findThisIn?._id, {
			price: Number(price) ? Number(price) : Number(findThisIn?.price),
			reseller_price: Number(reseller_price)
				? Number(reseller_price)
				: Number(findThisIn?.reseller_price),
			topuser_price: Number(topuser_price)
				? Number(topuser_price)
				: Number(findThisIn?.topuser_price),
			enabler: enabler ? enabler : findThisIn?.enabler,
		});

		let getNew = await dataPlanRepository.findById(id);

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
			data: {
				...findThis,
				...fieldsOf(getNew),
				provider_price: findThis?.price,
			},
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

		let findThisIn = await dataPlanRepository.findById(id);

		if (!findThisIn) return ErrorResponse(res, 400, "Data Plan not found");

		await dataPlanRepository.remove(findThisIn?._id);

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

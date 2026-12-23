import type { ApiRequest, ApiResponse } from "../../http/types";
import { purchaseEducation } from "./education.service";
import { requireService } from "../../services/purchase.service";
import { purchaseContextOf } from "../../lib/request-context";
import { pendingMessage } from "../../services/purchase.service";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import { validationResult } from "express-validator";
import { ErrorResponse, numberWithCommas } from "../../lib/api-helpers";
import axios from "axios";
import { dataValidationControl } from "../user/user.controller";
import { educationRepository } from "../../repositories/education.repository";
import { contentRepository } from "../../repositories/content.repository";
import { isValidObjectId } from "../../middleware/auth";

import { fieldsOf } from "../../repositories/plain";
export const buyEducationPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		const usecase = await requireService("education");
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { type, numberOfPin, subType, jambID, pin } = req?.body;
		const { transaction, itemId, providerData, pending, unitPrice } =
			await purchaseEducation(
				purchaseContextOf(req),
				{ type, numberOfPin, subType, jambID, pin },
				usecase
			);

		const bought = `${type} Education purchase NGN ${numberWithCommas(
			Number(unitPrice).toFixed(2)
		)} for ${numberOfPin} pin(s)`;
		res.json({
			msg: pending ? pendingMessage(bought) : `${bought} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: pending ? 400 : providerData?.data?.code || 200,
							data_pin: transaction?.properties?.data_pin,
							reference: itemId,
							description: transaction?.description,
							type: transaction?.type,
							message: transaction?.statusText,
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

		// ISS-0049: an incomplete picture is refused (it used to be dropped, and the plan created without one)
		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		let findInPlan = await educationRepository.findPlanByType(
			type?.toUpperCase()
		);

		if (findInPlan)
			return ErrorResponse(res, 400, "Education Plan with same type exist", [
				"type",
			]);

		let newEducation = await educationRepository.createPlan({
			price,
			type: type?.toUpperCase(),
			resellerPrice,
			topuserPrice,
			image: savedData?.[0],
		});

		for (let f = 0; f < savedData.length; f++) {
			try {
				await contentRepository.attach(savedData[f], {
					reference: newEducation?._id,
					user: req?.user?._id,
				});
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}
		}

		let getNew = await educationRepository.findPlanById(newEducation?._id);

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

		// a picture is optional on a change; one that is sent without an `_id` is a new upload and must be complete
		// (ISS-0049: an incomplete one used to be dropped silently)
		if (image && !image?._id) {
			await dataValidationControl(
				res,
				[image],
				finalData,
				savedData,
				errArr,
				"image"
			);
			if (errArr?.length > 0)
				return ErrorResponse(res, 400, null, null, errArr);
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

		let findThisIn = await educationRepository.findPlan(id, req?.userDomain);

		if (!findThisIn) return ErrorResponse(res, 400, "Education Plan not found");

		await educationRepository.updatePlan(findThisIn?._id, {
			price: Number(price) ? Number(price) : Number(findThisIn?.price),
			resellerPrice: Number(resellerPrice)
				? Number(resellerPrice)
				: Number(findThisIn?.resellerPrice),
			topuserPrice: Number(topuserPrice)
				? Number(topuserPrice)
				: Number(findThisIn?.topuserPrice),
			enabler: enabler ? enabler : findThisIn?.enabler,
			image: savedData?.[0] ?? findThisIn?.image,
		});

		if (!image?._id) {
			for (let f = 0; f < savedData.length; f++) {
				try {
					await contentRepository.attach(savedData[f], {
						reference: findThisIn?._id,
						user: req?.user?._id,
					});
				} catch (error) {
					console.log({ error: error.message });
					return ErrorResponse(res, 400, error.message);
				}
			}
		}

		let getNew = await educationRepository.findPlanById(id);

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

		let findThisIn = await educationRepository.findPlan(id, req?.userDomain);

		if (!findThisIn) return ErrorResponse(res, 400, "Education Plan not found");

		await educationRepository.removePlan(findThisIn?._id);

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
		let totalEducation = await educationRepository.listPlans(
			req?.userAuth === "api"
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
				let reD: any = { ...fieldsOf(totalEducation?.[d]) },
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

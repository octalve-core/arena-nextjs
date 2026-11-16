import type { ApiRequest, ApiResponse } from "../../http/types";
import { purchaseEducation } from "./education.service";
import { requireService } from "../../services/purchase.service";
import { purchaseContextOf } from "../../lib/request-context";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import { validationResult } from "express-validator";
import { ErrorResponse, numberWithCommas } from "../../lib/api-helpers";
import axios from "axios";
import { dataValidationControl } from "../user/user.controller";
import EducationPlanModel from "../../models/education-plan.model";
import ContentModel from "../../models/content.model";
import { isValidObjectId } from "../../middleware/auth";

export const buyEducationPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		const usecase = await requireService("education");
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { type, numberOfPin, subType, jambID, pin } = req?.body;
		const { transaction, itemId, providerData, unitPrice } =
			await purchaseEducation(
				purchaseContextOf(req),
				{ type, numberOfPin, subType, jambID, pin },
				usecase
			);

		res.json({
			msg: `${type} Education purchase NGN ${numberWithCommas(
				Number(unitPrice).toFixed(2)
			)} for ${numberOfPin} pin(s) was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: providerData?.data?.code ? providerData?.data?.code : 200,
							data_pin: transaction?.properties?.data_pin,
							reference: itemId,
							description: transaction?.description,
							type: transaction?.type,
							message: transaction?.statusText,
						}
					: { ...transaction?._doc, user: req?.user },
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

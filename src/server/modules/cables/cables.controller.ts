import type { ApiRequest, ApiResponse } from "../../http/types";
import { purchaseCable } from "./cables.service";
import { requireService } from "../../services/purchase.service";
import { purchaseContextOf } from "../../lib/request-context";
import { pendingMessage } from "../../services/purchase.service";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import { validationResult } from "express-validator";
import { ErrorResponse, numberWithCommas } from "../../lib/api-helpers";
import axios from "axios";

import { fieldsOf } from "../../repositories/plain";
export const buyCablesPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		await requireService("cables");
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { type, smartCardNo, productsCode, packagename, amount, pin } =
			req.body;
		const { transaction, itemId, providerData, pending, price, hasPackage } =
			await purchaseCable(purchaseContextOf(req), {
				type,
				smartCardNo,
				productsCode,
				packagename,
				amount,
				pin,
			});

		const bought = `${type} cables purchase NGN ${numberWithCommas(
			Number(price).toFixed(2)
		)} ${hasPackage ? `of ${packagename}` : ""} to ${smartCardNo}`;
		res.json({
			msg: pending ? pendingMessage(bought) : `${bought} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: pending ? 400 : providerData?.code || 200,
							reference: itemId,
							description: transaction?.description,
							type: transaction?.type,
							message: providerData?.message,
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

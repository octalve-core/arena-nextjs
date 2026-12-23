import type { ApiRequest, ApiResponse } from "../../http/types";
import { domainOf } from "../../repositories/wallet.repository";
import { payReferralBonus } from "../../services/referral.service";
import { purchaseElectricity } from "./electricity.service";
import { requireService } from "../../services/purchase.service";
import { purchaseContextOf } from "../../lib/request-context";
import { pendingMessage } from "../../services/purchase.service";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import { validationResult } from "express-validator";
import { ErrorResponse, numberWithCommas } from "../../lib/api-helpers";
import axios from "axios";

import { fieldsOf } from "../../repositories/plain";
export const buyElectricyPlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		const usecase = await requireService("electricity");
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { type, disco, phoneNumber, amount, meterNo, pin } = req.body;
		const { transaction, itemId, providerData, pending } =
			await purchaseElectricity(
				purchaseContextOf(req),
				{ type, disco, phoneNumber, amount, meterNo, pin },
				usecase
			);

		const bought = `${disco} ${type?.toLowerCase()} electricity purchase NGN ${numberWithCommas(
			Number(amount).toFixed(2)
		)} for ${meterNo}`;
		res.json({
			msg: pending ? pendingMessage(bought) : `${bought} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: pending ? 400 : providerData?.data?.code || 200,
							reference: itemId,
							description: transaction?.description,
							type: transaction?.type,
							token: providerData?.data?.token,
							unit: providerData?.data?.unit,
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

export const validateMeterNo = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { type, disco, meterNo } = req.body;

		type = type?.toUpperCase();
		disco = disco?.toUpperCase();

		try {
			var res1 = await axios.get(
				["spikemobile", "teetop", "honourworld"]?.includes(
					process.env.PROVIDER_API_NAME
				)
					? `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/electricity`
					: `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/direct/electricity`,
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
			let name = item?.disco ? item?.disco?.toUpperCase() : item?.toUpperCase();
			return name?.includes(disco?.toUpperCase());
		});

		if (!findThis) return ErrorResponse(res, 400, "Electricity Plan not found");

		try {
			var resBuy = await axios.post(
				`/api/${
					process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
				}/electricity/validate`,
				{ type, disco, meterNo },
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

/** The legacy signature over payReferralBonus, kept for the wallet controller until it moves onto services. */
export const referralSystem = async (
	req,
	_res,
	usecase,
	factorPrice,
	type,
	thisCase: "transaction" | "wallet" = "transaction"
) =>
	payReferralBonus({
		payer: req?.user,
		domain: domainOf(req?.userDomain),
		usecase: usecase?.[0],
		amount: factorPrice,
		type,
		trigger: thisCase,
	});

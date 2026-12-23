import type { ApiRequest, ApiResponse } from "../../http/types";
import { ServiceError, respondServiceError } from "../../lib/service-error";
import {
	loadAirtimeConfig,
	purchaseAirtime,
	purchaseAirtimePin,
} from "./airtime.service";
import { validationResult } from "express-validator";
import { numberWithCommas } from "../../lib/api-helpers";
import { purchaseContextOf } from "../../lib/request-context";
import { pendingMessage } from "../../services/purchase.service";

import { fieldsOf } from "../../repositories/plain";
export const buyAirtimePlan = async (req: ApiRequest, res: ApiResponse) => {
	try {
		const usecase = await loadAirtimeConfig();

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { network, amount, phone, pin, type } = req.body;
		const { transaction, itemId, providerData, pending } =
			await purchaseAirtime(
				purchaseContextOf(req),
				{ network, amount, phone, pin, type },
				usecase
			);

		const bought = `Airtime purchase NGN ${numberWithCommas(
			Number(amount).toFixed(2)
		)} for ${phone?.split(" ")?.join("")}`;
		res.json({
			msg: pending ? pendingMessage(bought) : `${bought} was successful`,
			data:
				req?.userAuth === "api"
					? {
							code: pending ? 400 : providerData?.data?.code || 200,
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

export const generateAirtimePin = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const { name, network, amount, quantity, pin } = req?.body;
		const { transaction, itemId, providerData, total, pending } =
			await purchaseAirtimePin(purchaseContextOf(req), {
				name,
				network,
				amount,
				quantity,
				pin,
			});

		const bought = `${network} Airtime pin purchase of NGN ${numberWithCommas(
			Number(total).toFixed(2)
		)} for quantity: ${quantity}`;
		res.json({
			msg: pending ? pendingMessage(bought) : `${bought} successful`,
			data:
				req?.userAuth === "api"
					? {
							code: pending ? 400 : providerData?.data?.code || 200,
							data_pin: providerData?.data_pin,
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

import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import axios from "axios";
import {
	APIfeatures,
	ErrorResponse,
	numberWithCommas,
	pagination,
} from "../../lib/api-helpers";
import AirtimeConverter from "../../models/airtime-converter.model";
import { isValidObjectId } from "../../middleware/auth";
import UserModel from "../../models/user.model";
import { getSerialNo } from "../data/data.controller";
import ConversionNumber from "../../models/conversion-number.model";
import UseCaseModel from "../../models/use-case.model";
import WalletHistory from "../../models/wallet-history.model";
import WalletModel from "../../models/wallet.model";
import { client } from "../../lib/cache";
import moment from "moment";
import NotificationModel from "../../models/notification.model";

export const getBankAccountName = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { account_number, bank_code } = req?.body;
		let res1;
		try {
			res1 = await axios.get(
				`/bank/resolve?account_number=${account_number}&bank_code=${bank_code}`,
				{
					baseURL: "https://api.paystack.co",
					headers: {
						Authorization: `Bearer ${
							process.env.PAYSTACK_KEY
								? process.env.PAYSTACK_KEY
								: process.env.TEMP_PAYSTACK_KEY
						}`,
					},
				}
			);
		} catch (error) {
			console.log({ errorPaystack: error.response?.data });
			// return ErrorResponse(
			// 	res,
			// 	400,
			// 	error?.response?.data?.message
			// 		? error?.response?.data?.message
			// 		: error?.message,
			// 	"paystack"
			// );
		}

		if (!res1) {
			if (process.env?.MONNIFY_SECRET_KEY) {
				try {
					var resAuth = await axios.post(
						`/api/v1/auth/login`,
						{},
						{
							baseURL: process?.env?.MONNIFY_API_ENDPOINT,
							auth: {
								username: process?.env?.MONNIFY_API_KEY,
								password: process?.env?.MONNIFY_SECRET_KEY,
							},
						}
					);
				} catch (error) {
					console.log({ error: error.message });
					console.log({ errorAPIMonnify: error.response?.data });
					// return ErrorResponse(
					// 	res,
					// 	400,
					// 	error?.response?.data?.error_description
					// 		? error?.response?.data?.error_description
					// 		: error?.message
					// );
				}

				try {
					var resMon = await axios.get(
						`/api/v1/disbursements/account/validate?accountNumber=${account_number}&bankCode=${bank_code}`,
						{
							baseURL: process?.env?.MONNIFY_API_ENDPOINT,
							headers: {
								Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
							},
						}
					);
				} catch (error) {
					console.log({ error: error.message });
					console.log({ errorAPIMonnify: error.response?.data });
					// return ErrorResponse(
					// 	res,
					// 	400,
					// 	error?.response?.data?.responseMessage
					// 		? error?.response?.data?.responseMessage
					// 		: error?.message
					// );
				}
			}
		}

		res.json({
			data: res1
				? res1?.data?.data
				: {
						account_number: resMon?.data?.responseBody?.accountNumber,
						account_name: resMon?.data?.responseBody?.accountName,
						bank_id: resMon?.data?.responseBody?.bankCode,
					},
			msg: res1 ? res1?.data?.message : resMon?.data?.responseMessage,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getListOfBanks = async (req: ApiRequest, res: ApiResponse) => {
	try {
		try {
			var res1 = await axios.get(`/bank?currency=NGN`, {
				baseURL: "https://api.paystack.co",

				headers: {
					Authorization: `Bearer ${
						process.env.PAYSTACK_KEY
							? process.env.PAYSTACK_KEY
							: process.env.TEMP_PAYSTACK_KEY
					}`,
				},
			});
		} catch (error) {
			console.log({ error: error.response?.data });
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.message
					? error?.response?.data?.message
					: error?.message,
				"paystack"
			);
		}

		let main: any = { data: res1?.data?.data, msg: res1?.data?.message };

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 480
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getConverterHistory = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let { user } = req?.params;

		let find = req?.user?.privilege === "agent" ? {} : { user: req?.user?._id };

		if (user) {
			let checkId = isValidObjectId(user);

			if (!checkId) return ErrorResponse(res, 404, "User not found", "user");
			let checkUser = await UserModel.findById(user);
			if (!checkUser) return ErrorResponse(res, 404, "User not found", "user");
			find = { ...find, user };
		}

		let features = new APIfeatures(
			AirtimeConverter.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query.populate("user");

		let totalData = await AirtimeConverter.find(find);

		let paginate = pagination(
			totalData?.length,
			req?.query?.page,
			req?.query?.limit,
			data?.length
		);

		res.json({
			msg: "Airtime conversion successfully retrieved",
			data,
			paginate,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const addConversion = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let usecase = await UseCaseModel.find();

		if (usecase?.[0]?.airtimeToCash !== "enable")
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"airtimeToCash"
			);

		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		var {
			reference,
			bank_name,
			account_number,
			account_name,
			network,
			amount,
			credit_mode,
		} = req?.body;

		let creditMode = ["bank", "wallet"];

		if (!creditMode?.includes(credit_mode))
			return ErrorResponse(res, 400, "", "", [
				{
					msg: "Invalid credit mode",
					param: "credit_mode",
					suggesstions: creditMode,
				},
			]);
		if (Number(amount) <= 0)
			return ErrorResponse(
				res,
				400,
				"Invalid amount, kindly double check",
				"amount"
			);

		if (usecase?.[0]?.airtimeToCashMini > Number(amount))
			// @ts-expect-error LEGACY BUG: variable is undefined/uninitialised here; throws ReferenceError at runtime (see docs/issues)
			errArr?.push({
				msg: `Minimum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.airtimeToCashMini).toFixed(2)
				)}`,
				param: "airtimeToCashMini",
			});
		if (usecase?.[0]?.airtimeToCashMax < Number(amount))
			// @ts-expect-error LEGACY BUG: variable is undefined/uninitialised here; throws ReferenceError at runtime (see docs/issues)
			errArr?.push({
				msg: `Maximum amount that can be initiated is NGN ${numberWithCommas(
					Number(usecase?.[0]?.airtimeToCashMax).toFixed(2)
				)}`,
				param: "airtimeToCashMax",
			});
		let errArr = [];

		if (credit_mode === "bank") {
			if (!bank_name)
				errArr.push({ msg: "Bank name is required", param: "bank_name" });
			if (!account_number)
				errArr.push({
					msg: "Account number is required",
					param: "account_number",
				});
			if (!account_name)
				errArr.push({ msg: "Account name is required", param: "account_name" });
		}

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);
		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();

			var item_id = await getSerialNo(
				res,
				AirtimeConverter,
				`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
					?.split(" ")
					?.join("|")}|AC`,
				{
					user: req?.user?._id,
					createdAt: {
						$gte: date,
					},
				}
			);
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message, "model");
		}

		var send_number = await ConversionNumber.findOne({
			network: network?.toUpperCase(),
		});

		if (!send_number)
			return ErrorResponse(
				res,
				400,
				"Conversion channel not available at the moment, please try again later",
				"number_sent_to"
			);

		var returnAmount,
			commission = Number(send_number?.percentage) / 100;

		returnAmount = Number(commission) * Number(amount);

		var newConvert = new AirtimeConverter({
			reference,
			bank_name,
			account_number,
			account_name,
			network,
			user: req?.user?._id,
			item_id,
			amount,
			number_sent_to: send_number?.telephone,
			credit_mode,
			returnAmount,
		});

		await newConvert?.save();

		let findAllAgent = await UserModel.find({ isAdmin: true }),
			allArr = [];

		for (let a = 0; a < findAllAgent.length; a++) {
			allArr?.push(findAllAgent?.[a]?._id);
		}

		try {
			var newNotification = new NotificationModel({
				user: req?.user?._id,
				recipients: [...allArr?.reverse()],
				message: `${req?.user?.lastName} ${req?.user?.firstName} of privilege:${
					req?.user?.privilege
				} submitted a request for airtime to cash conversion; amount: NGN ${numberWithCommas(
					amount
				)} ${network}, credit mode: ${credit_mode}`,
				priority: true,
			});
			await newNotification.save();
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		res.json({ msg: "Conversion submitted for processing", data: newConvert });
	} catch (error) {
		if (newConvert) {
			await AirtimeConverter.findByIdAndDelete(newConvert?._id);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const addNumber = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { network, telephone, percentage } = req?.body;

		let findNum = await ConversionNumber.findOne({
			network: network?.toUpperCase(),
		});

		if (findNum)
			return ErrorResponse(
				res,
				400,
				"You have already added a nubmer for this network, update the number if you need to",
				"network"
			);

		let newConversion = new ConversionNumber({
			telephone,
			percentage,
			network: network?.toUpperCase(),
			user: req?.user?._id,
		});

		await newConversion?.save();

		res.json({ msg: "Mobile Number add successfully", data: newConversion });
	} catch (error) {
		// @ts-expect-error LEGACY BUG: variable is undefined/uninitialised here; throws ReferenceError at runtime (see docs/issues)
		if (newConversion) {
			// @ts-expect-error LEGACY BUG: variable is undefined/uninitialised here; throws ReferenceError at runtime (see docs/issues)
			await AirtimeConverter.findByIdAndDelete(newConversion?._id);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updateNumber = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { telephone, percentage } = req?.body,
			{ id } = req?.params;

		let checkId = isValidObjectId(id);

		if (!checkId) return ErrorResponse(res, 400, "Invalid update id", "id");

		let findId = await ConversionNumber.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Updated data not found", "id");

		await ConversionNumber?.findByIdAndUpdate(
			id,
			{
				telephone: telephone ? telephone : findId?.telephone,
				percentage: percentage ? percentage : findId?.percentage,
			},
			{ new: true }
		);

		let newUpdate = await ConversionNumber.findById(id);

		res.json({ msg: "Mobile Number updated successfully", data: newUpdate });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const successUpdate = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { id } = req?.params;

		let checkId = isValidObjectId(id);

		if (!checkId) return ErrorResponse(res, 400, "Invalid update id", "id");

		let findId = await AirtimeConverter.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Updated data not found", "id");

		if (findId?.status)
			return ErrorResponse(res, 400, "Conversion already completed", "status");

		if (findId?.credit_mode === "wallet") {
			var findWallet = await WalletModel.findOne({ user: findId?.user });
			let percentageFind = await ConversionNumber.findOne({
				network: findId?.network?.toUpperCase(),
			});
			let today = moment();
			let date = today.startOf("day").toISOString();

			try {
				var wallet_item_id = await getSerialNo(
					res,
					WalletHistory,
					`${process.env?.AGENT_ACCOUNT_NAME?.toUpperCase()
						?.split(" ")
						?.join("|")}|WH|W`,
					{
						user: findId?.user,
						title: "wallet",
						createdAt: {
							$gte: date,
						},
					}
				);
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}

			var amount,
				commission = Number(percentageFind?.percentage) / 100;
			if (findId?.returnAmount) amount = Number(findId?.returnAmount).toFixed();
			else amount = Number(commission) * Number(findId?.amount);

			var newWallet = new WalletHistory({
				user: findWallet?.user,
				prevBalance:
					req?.userDomain === "test"
						? findWallet?.test_available
						: findWallet?.available,
				balance:
					req?.userDomain === "test"
						? findWallet?.test_available
						: Number(findWallet?.available) + Number(amount),
				type: "credit",
				description: "Airtime to cash wallet funding by the agent",
				amount,
				case: "manual",
				domain: req?.userDomain,
				channel: req?.userAuth,
				item_id: wallet_item_id,
				data: findId,
			});
			await newWallet?.save();
			let update =
				req?.userDomain === "test"
					? {
							test_available:
								Number(findWallet?.test_available) + Number(amount),
						}
					: { available: Number(findWallet?.available) + Number(amount) };
			await WalletModel.findOneAndUpdate({ user: findWallet?.user }, update);
		}

		await AirtimeConverter.findByIdAndUpdate(
			id,
			{
				status: true,
				statusText: "delivered",
			},
			{ new: true }
		);

		let sendData = await AirtimeConverter.findById(id).populate("user");

		res.json({
			msg: `Conversion marked completed${
				findId?.credit_mode === "wallet"
					? ` and user wallet credited with NGN ${numberWithCommas(
							Number(amount).toFixed(2)
						)}`
					: ""
			}`,
			data: sendData,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const declinedUpdate = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { id } = req?.params,
			{ reason } = req?.body;

		let checkId = isValidObjectId(id);

		if (!checkId) return ErrorResponse(res, 400, "Invalid update id", "id");

		let findId = await AirtimeConverter.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Updated data not found", "id");

		if (findId?.status)
			return ErrorResponse(res, 400, "Conversion already completed", "status");

		if (findId?.statusText === "declined")
			return ErrorResponse(res, 400, "Conversion already declined", "status");

		await AirtimeConverter.findByIdAndUpdate(
			id,
			{
				status: false,
				statusText: "declined",
				reason,
			},
			{ new: true }
		);

		let sendData = await AirtimeConverter.findById(id).populate("user");

		res.json({ msg: "Conversion marked declined", data: sendData });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getConverterNumber = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let totalData = await ConversionNumber.find({}).select("-user");

		res.json({
			msg: "Airtime conversion number successfully retrieved",
			data: totalData,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

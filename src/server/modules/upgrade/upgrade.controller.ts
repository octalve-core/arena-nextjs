import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import { isValidObjectId } from "../../middleware/auth";
import { ErrorResponse, numberWithCommas } from "../../lib/api-helpers";
import BecomeAgentModel from "../../models/become-agent.model";
import NotificationModel from "../../models/notification.model";
import UseCaseModel from "../../models/use-case.model";
import UserModel from "../../models/user.model";
import WalletHistory from "../../models/wallet-history.model";
import WalletModel from "../../models/wallet.model";
import { getSerialNo } from "../data/data.controller";
import moment from "moment";

export const becomeAnAgentTopUser = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let {
			businessName,
			stateOfResidence,
			// ninNumber,
			// dateOfBirth,
			// websiteURL,
			privilege,
		} = req.body;

		let privilegeArr = ["reseller", "topuser"];

		if (!privilegeArr?.includes(privilege))
			return ErrorResponse(res, 400, null, null, [
				{
					msg: "Invalid privilege type",
					param: "privilege",
					suggestions: privilegeArr,
				},
			]);

		let usecase = await UseCaseModel.find();
		let wallet = await WalletModel.findOne({ user: req?.user?._id });

		if (!wallet)
			return ErrorResponse(
				res,
				400,
				"This service is currently unavailable, please try again later",
				"wallet"
			);

		if (usecase?.[0]?.resellerUpgrade !== "enable" && privilege === "reseller")
			return ErrorResponse(
				res,
				400,
				"This service is currently unavailable, please try again later",
				"usecase"
			);

		if (usecase?.[0]?.topuserUpgrade !== "enable" && privilege === "topuser")
			return ErrorResponse(
				res,
				400,
				"This service is currently unavailable, please try again later",
				"usecase"
			);

		if (
			usecase?.[0]?.resellerUpgrade === "enable" &&
			privilege === "reseller"
		) {
			if (Number(usecase?.[0]?.resellerUpgradeFee) > Number(wallet?.available))
				return ErrorResponse(
					res,
					400,
					`You currently do not have sufficient wallet fund to proceed. Wallet: NGN ${numberWithCommas(
						Number(wallet?.available).toFixed(2)
					)}; Fee: NGN ${numberWithCommas(
						Number(usecase?.[0]?.resellerUpgradeFee).toFixed(2)
					)}`,
					"wallet"
				);
		}

		if (usecase?.[0]?.topuserUpgrade === "enable" && privilege === "topuser") {
			if (Number(usecase?.[0]?.topuserUpgradeFee) > Number(wallet?.available))
				return ErrorResponse(
					res,
					400,
					`You currently do not have sufficient wallet fund to proceed. Wallet: NGN ${numberWithCommas(
						Number(wallet?.available).toFixed(2)
					)}; Fee: NGN ${numberWithCommas(
						Number(usecase?.[0]?.topuserUpgradeFee).toFixed(2)
					)}`,
					"wallet"
				);
		}

		if (req?.user?.privilege === "topuser" && privilege === "topuser")
			return ErrorResponse(
				res,
				400,
				"You cannot upgrade to a state you already are",
				"privilege"
			);
		if (req?.user?.privilege === "reseller" && privilege === "reseller")
			return ErrorResponse(
				res,
				400,
				"You cannot upgrade to a state you already are",
				"privilege"
			);

		let findRequest = await BecomeAgentModel.findOne({
			status: false,
			privilege,
		});

		if (findRequest)
			return ErrorResponse(
				res,
				400,
				"You have a pending reqeust, please be patience for a response",
				"request"
			);

		let errArr = [];
		// if (websiteURL) {
		// 	let findURL = await BecomeAgentModel.findOne({
		// 		websiteURL,
		// 		status: true,
		// 		statusText: "approved",
		// 	});

		// 	if (findURL)
		// 		errArr?.push({ msg: "Website URL exist", param: "websiteURL" });
		// }
		let findBusinessName = await BecomeAgentModel.findOne({
			businessName,
			status: true,
			statusText: "approved",
		});

		if (findBusinessName)
			errArr?.push({ msg: "Business name exist", param: "businessName" });

		// let findNin = await BecomeAgentModel.findOne({
		// 	ninNumber,
		// 	status: true,
		// 	statusText: "approved",
		// });

		// if (findNin)
		// 	errArr?.push({ msg: "NIN number exist", param: "businessName" });

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		let newAgent = new BecomeAgentModel({
			privilege,
			user: req?.user?._id,
			// websiteURL,
			businessName,
			stateOfResidence,
			// dateOfBirth,
			// ninNumber,
		});

		await newAgent?.save();

		let findAllAgent = await UserModel.find({ privilege: "agent" }),
			allArr = [];

		for (let a = 0; a < findAllAgent.length; a++) {
			allArr?.push(findAllAgent?.[a]?._id);
		}

		try {
			var newNotification = new NotificationModel({
				user: req?.user?._id,
				recipients: [...allArr?.reverse()],
				message: `${req?.user?.lastName} ${req?.user?.firstName} of privilege:${req?.user?.privilege} submitted a request to become a ${privilege}`,
				priority: true,
			});
			await newNotification.save();
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		res.status(201).json({
			msg: `Request to be a ${privilege} submitted for processing`,
		});
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const approveBecomeAnAgentTopUser = async (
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

		if (!checkId) return ErrorResponse(res, 400, "Invalid id", "id");

		let findId = await BecomeAgentModel.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Request data not found", "id");

		if (findId?.status)
			return ErrorResponse(res, 404, `Request data already responded to`, "id");

		let { privilege, user } = findId;

		let usecase = await UseCaseModel.find();
		let wallet = await WalletModel.findOne({ user }),
			amount = 0;

		if (privilege === "reseller") {
			amount = usecase?.[0]?.resellerUpgradeFee;
			if (Number(usecase?.[0]?.resellerUpgradeFee) > Number(wallet?.available))
				return ErrorResponse(
					res,
					400,
					`User currently do not have sufficient wallet fund to proceed. Wallet: NGN ${numberWithCommas(
						Number(wallet?.available).toFixed(2)
					)}; Fee: NGN ${numberWithCommas(
						Number(usecase?.[0]?.resellerUpgradeFee).toFixed(2)
					)}`,
					"wallet"
				);
		}

		if (privilege === "topuser") {
			amount = usecase?.[0]?.topuserUpgradeFee;
			if (Number(usecase?.[0]?.topuserUpgradeFee) > Number(wallet?.available))
				return ErrorResponse(
					res,
					400,
					`User currently do not have sufficient wallet fund to proceed. Wallet: NGN ${numberWithCommas(
						Number(wallet?.available).toFixed(2)
					)}; Fee: NGN ${numberWithCommas(
						Number(usecase?.[0]?.topuserUpgradeFee).toFixed(2)
					)}`,
					"wallet"
				);
		}

		try {
			let today = moment(moment().subtract(24, "hours"));
			let date = today.toISOString();

			var wallet_item_id = await getSerialNo(res, WalletHistory, "WH|W", {
				user,
				title: "wallet",
				createdAt: {
					$gte: date,
				},
			});
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message, "model");
		}

		var newHistory = new WalletHistory({
			transaction: findId?._id,
			user,
			prevBalance: wallet?.available,
			balance: Number(wallet?.available) - Number(amount),
			usage: "upgrade",
			description: `Upgrade to ${privilege} fee`,
			amount,
			item_id: wallet_item_id,
			transPath: "BecomeAgent",
		});

		await newHistory?.save();

		await WalletModel.findOneAndUpdate(
			{ user },
			{
				available: Number(wallet?.available) - Number(amount),
			},
			{ new: true }
		);

		await UserModel.findByIdAndUpdate(
			user,
			{
				privilege,
			},
			{ new: true }
		);

		await BecomeAgentModel.findByIdAndUpdate(
			findId?._id,
			{
				status: true,
				statusText: "approved",
			},
			{ new: true }
		);

		try {
			var newNotification = new NotificationModel({
				user: req?.user?._id,
				recipients: [user],
				message: `Your request to be a ${privilege} has been approved`,
				priority: true,
			});
			await newNotification.save();
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		let sendDetail = await BecomeAgentModel.findById(findId?._id).populate(
			"user",
			"email lastName firstName avatar privilege"
		);

		res.json({
			msg: `${sendDetail?.user?.lastName} upgraded to ${privilege}`,
			data: sendDetail,
		});
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const declineBecomeAnAgentTopUser = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { id } = req?.params,
			{ reason } = req?.body;

		let checkId = isValidObjectId(id);

		if (!checkId) return ErrorResponse(res, 400, "Invalid id", "id");

		let findId = await BecomeAgentModel.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Data not found", "id");

		if (findId?.status)
			return ErrorResponse(res, 404, `Request data already responded to`, "id");

		let { privilege, user } = findId;

		await BecomeAgentModel.findByIdAndUpdate(
			findId?._id,
			{
				status: true,
				statusText: "declined",
				reason,
			},
			{ new: true }
		);

		try {
			var newNotification = new NotificationModel({
				user: req?.user?._id,
				recipients: [user],
				message: `Your request to be a ${privilege} has been declined.\n Reason: ${reason}`,
				priority: true,
			});
			await newNotification.save();
		} catch (error) {
			console.log({ error: error.message });
			return ErrorResponse(res, 400, error.message);
		}

		let sendDetail = await BecomeAgentModel.findById(findId?._id).populate(
			"user",
			"email lastName firstName avatar privilege"
		);

		res.json({
			msg: `${sendDetail?.user?.lastName} upgrading request to ${privilege} declined`,
			data: sendDetail,
		});
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const getBecomeAnAgentTopUser = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let findData = await BecomeAgentModel.find().populate(
			"user",
			"email lastName firstName avatar privilege"
		);

		res.json({
			msg: "Data successfully retrieved",
			data: findData,
		});
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

import type { ApiRequest, ApiResponse } from "../../http/types";
import { ErrorResponse, getUniquePasscode } from "../../lib/api-helpers";
import ApikeyModel from "../../models/apikey.model";
import { validationResult } from "express-validator";

export const fetchApikey = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"auth"
			);
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let keys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"live_key test_key webhook"
		);

		// No key yet is a normal state (the page offers to generate one), so it is 200 with no data, not a 404
		// that shows up as a failed request on every visit to the documentation page.
		if (!keys)
			return res.json({
				msg: "You have not generated any api key yet",
				data: null,
			});

		res.json({ msg: "Api key retrieved successfully", data: keys });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const generateApikey = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"auth"
			);
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let keys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"live_key test_key"
		);

		do {
			var test_key = `sk_test_${getUniquePasscode(24, "a")}`;

			var checkToken = await ApikeyModel.findOne({ test_key });
		} while (checkToken);

		do {
			var live_key = `sk_live_${getUniquePasscode(24, "a")}`;

			var checkTokenLive = await ApikeyModel.findOne({ live_key });
		} while (checkTokenLive);

		if (!keys) {
			let newKey = new ApikeyModel({
				user: req?.user?._id,
				test_key,
				live_key,
			});

			await newKey?.save();
		} else {
			await ApikeyModel.findByIdAndUpdate(keys?._id, {
				test_key,
				live_key,
			});
		}

		var genkeys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"live_key test_key webhook"
		);

		res.json({
			msg: "Api key generated successfully",
			data: genkeys,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const upgradeUserApikey = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"auth"
			);
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let keys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"-user -privilege"
		);

		if (!keys)
			return ErrorResponse(
				res,
				404,
				"User have not generated any api key yet",
				"key"
			);

		await ApikeyModel.findByIdAndUpdate(
			keys?._id,
			{
				privilege: "reseller",
			},
			{ new: true }
		);

		res.json({
			msg: "Api key upgraded successfully",
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const addWebookApikey = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"auth"
			);
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let keys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"-user -privilege"
		);

		if (!keys)
			return ErrorResponse(
				res,
				404,
				"User have not generated any api key yet",
				"key"
			);

		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { webhook } = req?.body;

		await ApikeyModel.findByIdAndUpdate(
			keys?._id,
			{
				webhook,
			},
			{ new: true }
		);

		var genkeys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"live_key test_key webhook"
		);

		res.json({
			msg: "Webhook endpoint successfully added",
			data: genkeys,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const removeWebookApikey = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"auth"
			);
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service not available for test channel",
				"domain"
			);
		let keys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"-user -privilege"
		);

		if (!keys)
			return ErrorResponse(
				res,
				404,
				"User have not generated any api key yet",
				"key"
			);

		await ApikeyModel.findByIdAndUpdate(
			keys?._id,
			{
				webhook: "",
			},
			{ new: true }
		);

		var genkeys = await ApikeyModel.findOne({ user: req?.user?._id }).select(
			"live_key test_key webhook"
		);

		res.json({
			msg: "Webhook endpoint removed successfully",
			data: genkeys,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

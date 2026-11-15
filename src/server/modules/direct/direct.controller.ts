import type { ApiRequest, ApiResponse } from "../../http/types";
import axios from "axios";
import { validationResult } from "express-validator";
import { ErrorResponse } from "../../lib/api-helpers";
import { client } from "../../lib/cache";
import EducationPlanModel from "../../models/education-plan.model";

export const getEducationTypes = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let totalEducation = await EducationPlanModel.find({})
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
		if (returnedData?.length === 0)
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
						headers: {
							Authorization: `Bearer ${process.env.PROVIDER_API_KEY}`,
						},
					}
				);
			} catch (error) {
				console.log({
					errorAPI: error.response?.data,
					message: error?.message,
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
					"provider"
				);
			}
		let main: any = {
			msg: "Education package successfully retrieved",
			data: returnedData?.length === 0 ? res1?.data?.data : returnedData,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 30
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getAPICablesPackages = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		try {
			var res1 = await axios.get(
				["spikemobile", "teetop", "honourworld"]?.includes(
					process.env.PROVIDER_API_NAME
				)
					? `/api/${process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"}/cables`
					: `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/direct/cables-packages`,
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
		let main: any = {
			msg: "Cables package successfully retrieved",
			data: res1?.data?.data,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 30
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getAPICablesType = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		try {
			var res1 = await axios.get(
				["spikemobile", "teetop", "honourworld"]?.includes(
					process.env.PROVIDER_API_NAME
				)
					? `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/cables/types`
					: `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/direct/cables-types`,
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

		let main: any = {
			msg: "Cable type successfully retrieved",
			data: res1?.data?.data,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 30
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getAPIElectricity = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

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

		let main: any = {
			msg: "Electricity successfully retrieved",
			data: res1?.data?.data,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 30
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getAPIData = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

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
		let main: any = {
			msg: "Data successfully retrieved",
			data: res1.data?.data || (res as any)?.data,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 30
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getAPINetwork = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		try {
			var res1 = await axios.get(
				["spikemobile", "teetop", "honourworld"]?.includes(
					process.env.PROVIDER_API_NAME
				)
					? `/api/${process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"}/network`
					: `/api/${
							process.env.PROVIDER_API_ENDPOINT_VERSION || "v1"
						}/direct/network`,
				{
					baseURL: process?.env?.PROVIDER_API_ENDPOINT,
					headers: { Authorization: `Bearer ${process.env.PROVIDER_API_KEY}` },
				}
			);
		} catch (error) {
			console.log({ error: error.response?.data, message: error?.message });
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
		let main: any = {
			msg: "Network successfully retrieved",
			data: res1?.data?.data,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 30
		);

		res.json(main);
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

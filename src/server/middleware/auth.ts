import type { ApiRequest, ApiResponse, NextFn } from "../http/types";
import jwt from "jsonwebtoken";
import UserModel from "../models/user.model";
import mongoose from "mongoose";
import { ErrorResponse } from "../lib/api-helpers";
import LoginModel from "../models/login.model";
import { coundownTimer } from "../modules/user/user.controller";
import ApikeyModel from "../models/apikey.model";
import moment from "moment";
import JwtToken from "../models/jwt-token.model";
import DeviceDetector from "node-device-detector";
import ClientHints from "node-device-detector/client-hints.js";

export const UserAuth = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		let token = req.header("Authorization");
		if (!token)
			return res.status(401).json({
				error: [{ msg: "Forbidden, Unauthorized User", param: "token" }],
			});
		let user,
			tokenAuthCheck = token?.split(" "),
			tokenAuth,
			tokenDomain;

		if (tokenAuthCheck?.[0] === "Bearer") {
			let checkLevel = tokenAuthCheck?.[1]?.split("_")[1];
			let checkKey = await ApikeyModel.findOne(
				checkLevel === "live"
					? { live_key: tokenAuthCheck?.[1] }
					: { test_key: tokenAuthCheck?.[1] }
			);

			if (!checkKey)
				return res.status(403).json({
					error: [
						{
							msg: "Invalid Authentication, Unauthorized User",
							param: "token",
						},
					],
				});

			let thisUser = await UserModel.findById(checkKey?.user);

			if (thisUser?.privilege !== "reseller" && thisUser?.privilege !== "agent")
				return res.status(403).json({
					error: [
						{
							msg: "Your account is not yet upgraded as a reseller",
							param: "key",
						},
					],
				});

			tokenAuth = "api";
			tokenDomain = checkLevel;

			user = {
				id: checkKey?.user,
			};
		} else {
			let tokenSplit = token.split(".");

			if (tokenSplit.length !== 3)
				return res.status(401).json({
					error: [{ msg: "Forbidden, Unauthorized User", param: "token" }],
				});

			let source = req.header("frontend-source");

			let sourceArr = ["webuser", "app"];

			tokenAuth = sourceArr?.includes(source) ? source : "auth";
			tokenDomain = "live";

			try {
				user = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
				if (!["spikemobile"]?.includes(process.env.PROVIDER_API_NAME))
					if (
						req?.method?.toUpperCase() !== "GET" &&
						!req?.routes?.includes("wallet/manage")
					) {
						let userJwt = await JwtToken.findOne({
							user: user?.id,
							channel: tokenAuth,
						});

						if (userJwt)
							if (userJwt?.token !== token) {
								return ErrorResponse(
									res,
									400,
									"Unauthorized User, Your account is currently active on another device, please login again on your current device to continue",
									"token"
								);
							}
					}
			} catch (error) {
				console.log({ errorAuth: error?.message });
				return res.status(403).json({
					error: [
						{
							msg: "Invalid Authentication, Unauthorized User",
							param: "token",
						},
					],
				});
			}
		}

		let userFind = await UserModel.findById(user?.id).select(
			"slug firstName lastName email isEmailVerified avatar privilege telephone status statusText isAdmin"
		);

		if (!userFind) {
			return res.status(404).json({
				error: [
					{
						msg: "Unauthorized User, User not found",
						param: "user",
					},
				],
			});
		}

		if (!userFind.isEmailVerified)
			return ErrorResponse(
				res,
				400,
				"Unauthorized User, Please verify your email to continue...",
				"email"
			);

		const detector = new DeviceDetector({
			clientIndexes: true,
			deviceIndexes: true,
			deviceAliasCode: false,
			// ... all options scroll to Setter/Getter/Options
		});

		const clientHints = new ClientHints();
		// Deviation from legacy: a request without a User-Agent used to throw inside the detector (500).
		const userAgent = req.headers["user-agent"] || "";
		const clientHintData = clientHints.parse(req.headers, {});
		const result1 = detector.detect(userAgent, clientHintData);

		req.user = userFind;
		req.userDomain = tokenDomain;
		req.userAuth = tokenAuth;
		req.deviceInfo = {
			...result1,
			ip: req?.ip,
		};

		next();
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const UserAgentAuth = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		if (req.user.privilege.toLowerCase() !== "agent") {
			return res.status(403).json({
				error: [
					{
						msg: "Unauthorized User, Access denied",
						detail: `Endpoint is available to agent alone`,
					},
				],
			});
		}

		next();
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const UserAgentUserAuth = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		if (req.user.privilege.toLowerCase() === "agent") {
			return res.status(403).json({
				error: [
					{
						msg: "Unauthorized User, Access denied",
						detail: `Endpoint is available to user alone`,
					},
				],
			});
		}

		next();
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const UserActive = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		if (!req.user.status) {
			return res.status(403).json({
				error: [
					{
						msg: `Access denied, your account is ${
							req?.user?.statusText
								? req?.user?.statusText
								: "inactive/suspended"
						}`,
						detail: `Account inactive, either not yet activated or suspended, contact admin`,
					},
				],
			});
		}

		next();
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const UserLoginTimer = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		let userFind = await UserModel.findOne({
			email: req?.body?.email?.toLowerCase(),
		}).select(
			"slug firstName lastName email isEmailVerified avatar privilege telephone status statusText"
		);

		if (!userFind) {
			return res.status(404).json({
				error: [
					{
						msg: "Unauthorized User, User not found",
						param: "user",
					},
				],
			});
		}

		if (!userFind.isEmailVerified)
			return ErrorResponse(
				res,
				400,
				"Unauthorized User, Please verify your email to continue...",
				"email"
			);

		let findLogin = await LoginModel.findOne({ user: userFind?._id });

		if (findLogin && !findLogin?.status) {
			if (moment(findLogin?.duration).diff(moment(), "m") <= 0) {
				await LoginModel.findByIdAndUpdate(
					findLogin?._id,
					{
						attempt: 0,
						status: true,
						statusText: "active",
						duration: null,
						no_of_suspension: findLogin?.no_of_suspension + 1,
					},
					{ new: true }
				);
			} else {
				return ErrorResponse(
					res,
					403,
					`Your account is currently suspended due to too many attempt... try again in ${coundownTimer(
						findLogin?.duration
					)}. Or you contact admin for a resolution`,
					"login"
				);
			}
		}

		next();
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

// Validator function
export const isValidObjectId = id => {
	const { ObjectId } = mongoose.Types;

	if (ObjectId.isValid(id)) {
		if (String(new ObjectId(id)) === id) return true;
		return false;
	}
	return false;
};

export const DevAuth = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		let token = req.header("Authorization");
		if (!token)
			return res.status(401).json({
				error: [{ msg: "Forbidden, Unauthorized User", param: "auth" }],
			});

		let newToken = new Buffer(token?.split(" ")[1], "base64")
			?.toString()
			?.split(":");

		if (
			newToken?.[0] !== process?.env?.DEV_USERNAME ||
			newToken?.[1] !== process?.env?.DEV_PASSWORD
		) {
			return res.status(401).json({
				error: [
					{
						msg: "Forbidden, Unauthorized User",
						param: "auth",
						detail: "Endpoint only accessible by the developer",
					},
				],
			});
		}
		req.user = newToken;
		next();
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const UserAuthNonNecessary = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		const detector = new DeviceDetector({
			clientIndexes: true,
			deviceIndexes: true,
			deviceAliasCode: false,
			// ... all options scroll to Setter/Getter/Options
		});

		const clientHints = new ClientHints();
		// Deviation from legacy: a request without a User-Agent used to throw inside the detector (500).
		const userAgent = req.headers["user-agent"] || "";
		const clientHintData = clientHints.parse(req.headers, {});
		const result1 = detector.detect(userAgent, clientHintData);

		let source = req.header("frontend-source");

		let sourceArr = ["webuser", "app"],
			tokenAuth = sourceArr?.includes(source) ? source : "auth",
			tokenDomain = "live";

		req.deviceInfo = {
			...result1,
			ip: req?.ip,
		};

		req.userDomain = tokenDomain;
		req.userAuth = tokenAuth;

		next();
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

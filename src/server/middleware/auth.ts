import type { ApiRequest, ApiResponse, NextFn } from "../http/types";
import jwt from "jsonwebtoken";
import { isId } from "../lib/new-id";
import { ErrorResponse } from "../lib/api-helpers";
import { coundownTimer } from "../lib/countdown";
import { FailureLimiter, sameSecret } from "../lib/secret-gate";
import { apiKeyRepository } from "../repositories/api-key.repository";
import { jwtTokenRepository } from "../repositories/jwt-token.repository";
import { loginAttemptRepository } from "../repositories/login-attempt.repository";
import { userRepository } from "../repositories/user.repository";
import { staffRefusal } from "./staff-access";
import moment from "moment";
import DeviceDetector from "node-device-detector";
import ClientHints from "node-device-detector/client-hints.js";

/**
 * Whether `token` may still change things: it must be a session the person holds now, so that a newer login ends the
 * older one. Deployments that allow several devices (`spikemobile`) do not ask.
 */
export const sessionIsCurrent = async (userId: unknown, token: string) =>
	["spikemobile"].includes(process.env.PROVIDER_API_NAME) ||
	(await jwtTokenRepository.isCurrent(userId, token));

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
			let checkKey = await apiKeyRepository.findByKey(
				checkLevel,
				tokenAuthCheck?.[1]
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

			let thisUser = await userRepository.findById(checkKey?.user);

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

		let userFind = await userRepository.findForSession(user?.id);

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

		// a token made before the password was last changed is finished, for reading as well as for writing
		if (
			tokenAuth !== "api" &&
			Number(user?.v ?? 0) !== Number(userFind.tokenVersion ?? 0)
		)
			return ErrorResponse(
				res,
				403,
				"Your session has ended, please login again",
				"token"
			);

		// only the session held now may change things: a newer login replaces the older one
		if (
			tokenAuth !== "api" &&
			req?.method?.toUpperCase() !== "GET" &&
			!(await sessionIsCurrent(user?.id, token))
		)
			return ErrorResponse(
				res,
				400,
				"Unauthorized User, Your account is currently active on another device, please login again on your current device to continue",
				"token"
			);

		if (!userFind.isEmailVerified)
			return ErrorResponse(
				res,
				400,
				"Unauthorized User, Please verify your email to continue...",
				"email"
			);

		// both ways in (a session, an API key) have met here: what an employee may do, and a disabled account
		const refusal = staffRefusal(req, userFind, tokenAuth);
		if (refusal) return ErrorResponse(res, 403, refusal, "role");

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
		let userFind = await userRepository.findForLogin(
			req?.body?.email?.toLowerCase()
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

		let findLogin = await loginAttemptRepository.findByUser(userFind?._id);

		if (findLogin && !findLogin?.status) {
			if (moment(findLogin?.duration).diff(moment(), "m") <= 0) {
				await loginAttemptRepository.reactivate(
					findLogin?._id,
					findLogin?.no_of_suspension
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
export const isValidObjectId = (id: unknown): boolean => isId(id);

/** Wrong developer credentials per address: the developer password cannot be guessed at the mount's call rate. */
const devFailures = new FailureLimiter("dev-auth", 5, 5 * 60_000);

/**
 * The developer's own endpoints (HTTP Basic against DEV_USERNAME / DEV_PASSWORD). It fails closed: no
 * credentials configured, no header, a header that is not `<scheme> <base64>` (the old code threw on it and
 * answered 500), or a wrong pair all answer 401; the pair is compared in constant time and wrong pairs are counted
 * per address (ISS-0054).
 */
export const DevAuth = async (
	req: ApiRequest,
	res: ApiResponse,
	next: NextFn
) => {
	try {
		const deny = (detail?: string) =>
			res.status(401).json({
				error: [
					{
						msg: "Forbidden, Unauthorized User",
						param: "auth",
						...(detail ? { detail } : {}),
					},
				],
			});
		const token = req.header("Authorization");
		if (!token) return deny();

		if (await devFailures.blocked(req.ip))
			return res.status(429).json({
				error: [
					{
						msg: "Too many wrong attempts, please try again in a few minutes.",
						param: "auth",
					},
				],
			});

		const username = process.env.DEV_USERNAME;
		const password = process.env.DEV_PASSWORD;
		const encoded = token.split(" ")[1];
		if (!username || !password || !encoded)
			return deny("Endpoint only accessible by the developer");

		const given = Buffer.from(encoded, "base64").toString();
		const split = given.indexOf(":");
		const givenUser = split < 0 ? given : given.slice(0, split);
		const givenPassword = split < 0 ? "" : given.slice(split + 1);
		// both compared every time (no early exit on the first wrong half)
		const userOk = sameSecret(givenUser, username);
		const passwordOk = sameSecret(givenPassword, password);
		if (!userOk || !passwordOk) {
			await devFailures.fail(req.ip);
			return deny("Endpoint only accessible by the developer");
		}
		await devFailures.succeed(req.ip);
		req.user = [givenUser];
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

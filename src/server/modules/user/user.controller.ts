import {
	RESET_CODE_MS,
	wrongCodes,
	wrongResetCodes,
} from "../../lib/code-limits";
import { log } from "../../lib/logger";
import { isProtectedAccount, seesAllRecords } from "../../../shared/roles";
import { isDisabledStaff, isEmployee } from "../../../shared/staff";
import type { ApiRequest, ApiResponse } from "../../http/types";
import bcrypt from "bcryptjs";
import moment from "moment";
import { validationResult } from "express-validator";
import {
	ErrorResponse,
	getUniquePasscode,
	pagination,
} from "../../lib/api-helpers";
import jwt from "jsonwebtoken";
import { removeGeneral } from "../file/file.routes";
import { EmailGmail } from "../../lib/mailer";
import { excludedAdminEmails } from "../../lib/admin-notify";
import { randomBytes } from "node:crypto";
import { walletRepository } from "../../repositories/wallet.repository";
import { openWallet } from "../wallet/wallet.service";
import axios from "axios";
import { isValidObjectId, sessionIsCurrent } from "../../middleware/auth";
import { paystackBaseUrl } from "../../lib/paystack";
import { PASSWORD_RULE, passwordProblem } from "../../../shared/password";
import { coundownTimer } from "../../lib/countdown";
import { activityRepository } from "../../repositories/activity.repository";
import { jwtTokenRepository } from "../../repositories/jwt-token.repository";
import { loginAttemptRepository } from "../../repositories/login-attempt.repository";
import { userRepository } from "../../repositories/user.repository";
import { transactionRepository } from "../../repositories/transaction.repository";
import { walletHistoryRepository } from "../../repositories/wallet-history.repository";
import { contentRepository } from "../../repositories/content.repository";
import { manualAccountRepository } from "../../repositories/manual-account.repository";
import { configRepository } from "../../repositories/config.repository";
import { referralRepository } from "../../repositories/referral.repository";

import { fieldsOf, snapshotOf } from "../../repositories/plain";
const getMonnifyAccessToken = async () => {
	if (
		!process.env?.MONNIFY_API_KEY ||
		!process.env?.MONNIFY_SECRET_KEY ||
		!process.env?.MONNIFY_API_ENDPOINT
	) {
		return null;
	}

	try {
		const authResponse = await axios.post(
			"/api/v1/auth/login",
			{},
			{
				baseURL: process.env.MONNIFY_API_ENDPOINT,
				auth: {
					username: process.env.MONNIFY_API_KEY,
					password: process.env.MONNIFY_SECRET_KEY,
				},
				headers: {
					"Content-Type": "application/json",
				},
				timeout: 15000,
			}
		);

		return authResponse?.data?.responseBody?.accessToken || null;
	} catch (error) {
		console.log({
			errorAPIMonnifyAuth: error.response?.data || error.message,
		});
		return null;
	}
};

const normalizeNigerianTelephone = (telephone = "") => {
	if (!telephone) return null;
	const digits = telephone.toString().replace(/\D/g, "");

	if (digits.length === 13 && digits.startsWith("234"))
		return "0" + digits.slice(3);
	if (digits.length === 11 && digits.startsWith("0")) return digits;
	if (digits.length === 10) return "0" + digits;

	return null;
};

const isValidNigerianTelephone = (telephone = "") => {
	return /^0\d{10}$/.test(telephone);
};

/**
 * The password e-mailed on activation and after a reset. Ten random digits: with the four there were (ISS-0096) a
 * staff account could be one of about 9,000 words.
 */
const temporaryPassword = () => `@Pass${getUniquePasscode(10)}`;

export const RegisterUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		var usecase = await configRepository.useCaseOrCreate();
		console.log(usecase);

		if (usecase?.registration !== "enable") {
			console.log("Comparison:", usecase?.registration == "enable");
			console.log(usecase?.registration);
			return ErrorResponse(
				res,
				400,
				"This service is currently not available, please try again later",
				"registration"
			);
		}

		let errors = validationResult(req);
		if (!errors.isEmpty()) {
			return res.status(400).json({
				error: errors.array(),
			});
		}

		let {
			firstName,
			lastName,
			email,
			dateOfBirth,
			telephone,
			bvn,
			password,
			referral,
		} = req.body;

		const normalizedTelephone = normalizeNigerianTelephone(telephone);

		let errArr = [];

		if (!validateEmail(email))
			errArr.push({ msg: "Invalid email", param: "email" });

		if (!normalizedTelephone || !isValidNigerianTelephone(normalizedTelephone))
			errArr.push({
				msg: "Telephone number must be a valid Nigerian number, 11 digits starting with 0",
				param: "telephone",
			});

		const checkEmail = await userRepository.findByEmail(email?.toLowerCase());
		if (checkEmail) errArr.push({ msg: "Email exist", param: "email" });

		const checkBvn = await userRepository.findByBvn(bvn?.replace(/\s+/g, ""));
		if (checkBvn) errArr.push({ msg: "BVN already exist", param: "email" });

		const checkTelephone = normalizedTelephone
			? await userRepository.findByTelephone(normalizedTelephone)
			: null;
		if (checkTelephone)
			errArr.push({ msg: "Telephone number exist", param: "telephone" });

		if (passwordProblem(password))
			errArr.push({ msg: PASSWORD_RULE, param: "password" });

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		// `var`: the catch below needs the token to delete the reserved account it may have created (ISS-0009)
		var monnifyAccessToken = await getMonnifyAccessToken();

		if (monnifyAccessToken && process.env.NODE_ENV === "production") {
			try {
				let data: any = {
					bvn: bvn,
					name: `${firstName} ${lastName}`.trim(),
					dateOfBirth: dateOfBirth,
					mobileNo: telephone.replace(/\s+/g, ""),
				};
				const bvnAuth = await axios.post(
					`/api/v1/vas/bvn-details-match`,
					data,
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${monnifyAccessToken}`,
						},
						timeout: 15000,
					}
				);

				if (
					bvnAuth?.data?.responseCode !== "00" &&
					bvnAuth?.data?.responseMessage?.toLowerCase() !== "success"
				) {
					log("warn", "bvn.refused", { code: bvnAuth?.data?.responseCode });
					return res.status(400).json({
						msg: "Invalid BVN",
						details: bvnAuth?.data?.responseMessage,
					});
				}
			} catch (error) {
				// never the error itself: it carries the access token, the BVN and the date of birth (ISS-0072)
				log("error", "bvn.check_failed", {
					status: error.response?.status,
					code: error.response?.data?.responseCode,
					error: error.message,
				});
				return res.status(500).json({
					error: [
						{
							msg: "BVN Verification Error",
							param: "server",
							details: error.response?.data?.responseMessage || error.message,
						},
					],
				});
			}
		}
		// } else {
		//   console.log(
		//     "Monnify auth unavailable, continuing registration without BVN verification."
		//   );
		// }

		var newUser, token, referralCode;
		do {
			token = getUniquePasscode(5);

			var checkToken = await userRepository.findByToken(token);
		} while (checkToken);
		do {
			referralCode = getUniquePasscode(5, "a");

			var checkReferral = await userRepository.findByReferralCode(
				referralCode?.toUpperCase()
			);
		} while (checkReferral);

		// Create salt && hash
		// Encrypt password
		let salt = await bcrypt.genSalt(12);
		// Save password
		let savePassword = await bcrypt.hash(password, salt);

		// Save data in database

		let datumm: any = {
			firstName,
			lastName,
			email: email?.toLowerCase(),
			telephone: normalizedTelephone,
			bvn: bvn?.replace(/\s+/g, ""),
			password: savePassword,
			referralCode: referralCode?.toUpperCase(),
		};

		newUser = await userRepository.create(
			usecase?.otpRegistration !== "enable"
				? {
						...datumm,
						isEmailVerified: true,
						status: true,
						statusText: "activated",
						case: "direct",
					}
				: { ...datumm, token }
		);

		if (usecase?.otpRegistration === "enable") {
			try {
				let mailSend = await mailProcessUser({
					...fieldsOf(newUser),
					fullname: `${lastName} ${firstName}`,
				});

				if (!mailSend && typeof mailSend !== "undefined")
					return ErrorResponse(res, 400, "Technical issue with mailing system");
			} catch (error) {
				await userRepository.remove(newUser?._id);
				await walletRepository.remove(newWallet?._id);

				console.log({ error: error.message });
				if (error) return ErrorResponse(res, 400, error.message, "mail");
			}
		}
		if (usecase?.otpRegistration !== "enable") {
			try {
				var newWallet = await openWallet(newUser?._id, telephone);
				var wallet_id = newWallet?.wallet_id;
			} catch (error) {
				await walletRepository.remove(newWallet?._id);
				await userRepository.remove(newUser?._id);
				console.log({ error: error.message });
				if (error) return ErrorResponse(res, 400, error.message, "wallet");
			}

			// if (process.env?.MONNIFY_SECRET_KEY) {
			//   try {
			//     var resAuth = await axios.post(
			//       `/api/v1/auth/login`,
			//       {},
			//       {
			//         baseURL: process?.env?.MONNIFY_API_ENDPOINT,
			//         auth: {
			//           username: process?.env?.MONNIFY_API_KEY,
			//           password: process?.env?.MONNIFY_SECRET_KEY,
			//         },
			//       }
			//     );
			//   } catch (error) {
			//     console.log({ error: error.message });
			//     console.log({ errorAPIMonnify: error.response?.data });
			//     res.status(500).json({
			//       error: [{ msg: "Monnify Authentication Error", param: "server" }],
			//     });
			//   }
			// }

			if (process.env?.MONNIFY_SECRET_KEY) {
				try {
					let data: any = {
						accountReference: wallet_id,
						accountName: `${newUser?.lastName} ${newUser?.firstName}`,
						currencyCode: "NGN",
						contractCode: process?.env?.MONNIFY_CONTRACT_CODE,
						customerEmail: newUser?.email,
						customerName: `${newUser?.lastName} ${newUser?.firstName}`,
						bvn: newUser?.bvn,
						getAllAvailableBanks: true,
					};

					var resMon = await axios.post(
						`/api/v2/bank-transfer/reserved-accounts`,
						data,
						{
							baseURL: process?.env?.MONNIFY_API_ENDPOINT,
							headers: {
								Authorization: `Bearer ${monnifyAccessToken}`,
							},
						}
					);

					if (resMon.data.responseMessage !== "success") {
						// Monnify account creation failed
						await userRepository.remove(newUser?._id);
						return res
							.status(500)
							.json({ msg: "Monnify Account Creation Failed" });
					}

					await userRepository.setWallet(newUser?._id, newWallet?._id);
				} catch (error) {
					console.log({ error: error.message });
					await userRepository.remove(newUser?._id);
					console.log({ errorAPIMonnify: error.response?.data });
					return res.status(500).json({
						error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
					});
				}
			}
		}

		if (referral) {
			let findReferral = await userRepository.findByReferralCode(
				referral?.toUpperCase()
			);

			if (findReferral) {
				await referralRepository.create(newUser?._id, findReferral?._id);
			}
		}

		let findAdmin = await userRepository.findAdminsExcept(
			excludedAdminEmails()
		);

		let sendEmails = findAdmin?.map(item => item?.email);

		if (sendEmails?.length > 0) {
			try {
				await mailProcessUser({
					...fieldsOf(newUser),
					fullname: `${lastName} ${firstName}`,
					email: sendEmails,
					type: "new_reg_user",
					subject: "New User Notification",
					Cemail: newUser?.email,
				});
			} catch (error) {}
		}

		res.status(201).json({
			status: "Okay",
			msg: `Welcome ${lastName} ${firstName} ${
				usecase?.otpRegistration !== "enable"
					? "please login to continue"
					: ", please visit your mail to verify your account"
			}`,
			data: usecase?.otpRegistration,
		});
	} catch (error) {
		if (usecase?.otpRegistration !== "enable") {
			if (process.env?.MONNIFY_SECRET_KEY) {
				if (resMon?.data?.responseBody) {
					await axios.delete(
						`/api/v1/bank-transfer/reserved-accounts/reference/${newWallet?.wallet_id}`,
						{
							baseURL: process?.env?.MONNIFY_API_ENDPOINT,
							headers: {
								Authorization: `Bearer ${monnifyAccessToken}`,
							},
						}
					);
				}
			}
		}
		console.log(error.message);
		await userRepository.remove(newUser?._id);
		res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};
// @route POST /api/v1.1/user/login
// @desc Login User
// @access Public User
const tooManyWrongCodes = (res: ApiResponse) =>
	ErrorResponse(
		res,
		429,
		"Too many wrong codes. Please try again in a few minutes.",
		"otp"
	);

export const LoginUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		// local-password @Pass4019

		let { email, password } = req.body;

		let userData = await userRepository.findForSignIn(email);

		// If no user in db
		if (!userData) {
			return ErrorResponse(res, 400, "Email/Telephone does not exist", "email");
		}

		// If no user in db
		if (!userData.isEmailVerified) {
			return ErrorResponse(
				res,
				400,
				"Please verify your email to continue...",
				"email"
			);
		}

		let findLogin = await loginAttemptRepository.findByUser(userData?._id);
		const suspended = Boolean(findLogin && !findLogin?.status);

		if (suspended) {
			if (moment(findLogin?.duration).diff(moment(), "m") <= 0) {
				await loginAttemptRepository.reactivate(
					findLogin?._id,
					findLogin?.no_of_suspension
				);
			} else {
				return ErrorResponse(
					res,
					400,
					`Your account is currently suspended due to too many attempt... try again in ${coundownTimer(
						findLogin?.duration
					)}. Or you contact admin for a resolution`,
					"login"
				);
			}
		}

		const suspend = async (id: string) => {
			const until = moment().add(3, "h");
			await loginAttemptRepository.suspend(id, until.toDate());
			return ErrorResponse(
				res,
				400,
				`Your account is currently suspended due to too many attempt... try again in ${coundownTimer(
					until
				)}. Or you contact admin for a resolution`,
				"login"
			);
		};

		// Counted BEFORE the password is looked at: with the count made afterwards, passwords sent together were all
		// checked before any of them was counted.
		const turn = await loginAttemptRepository.takeAttempt(userData?._id);
		if (turn.attempt > 5) {
			// five are being checked already. A count left this high with nothing in progress would never end by
			// itself, so it becomes the timed suspension.
			if (findLogin && moment().diff(findLogin?.updatedAt, "s") > 60)
				return suspend(turn._id);
			return ErrorResponse(
				res,
				400,
				"Too many sign-in attempts, please try again later",
				"login"
			);
		}

		// Know user found by email, comparing password
		const isMatch = await bcrypt.compare(password, userData.password);

		// If error
		if (!isMatch) {
			// as before, one wrong password straight after a suspension has run out suspends again
			if (suspended || turn.attempt >= 5) return suspend(turn._id);
			// the figure is the one the form has always shown (ADR 0007): 3 for the very first failure
			return ErrorResponse(
				res,
				400,
				`Invalid password...${
					findLogin ? 5 - turn.attempt : 3
				} attempt remaining`,
				"password"
			);
		}

		// told only to somebody who knows the password
		if (isDisabledStaff(userData))
			return ErrorResponse(
				res,
				403,
				"Your account has been disabled, please contact the administrator",
				"login"
			);

		// If login success, create accesstoken
		const accesstoken = createUserToken({
			id: userData._id,
			expAt: moment().add(1, "d"),
			v: userData.tokenVersion,
		});
		await userRepository.touchLastVisited(userData._id);

		await loginAttemptRepository.clearAttempts(userData?._id);

		await jwtTokenRepository.saveForChannel(
			userData?._id,
			req?.userAuth,
			accesstoken
		);

		await activityRepository.record({
			user: userData?._id,
			message: `Successful Login`,
			reference: userData?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: userData?.isAdmin,
		});

		let user = await userRepository.findProfile(userData?._id);

		res.json({
			status: "Okay",
			msg: `Welcome ${userData?.lastName} ${userData?.firstName}`,
			token: accesstoken,
			data: user,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

// @route GET /api/v1.1/user
// @desc Get User Details
// @access Private Authenticated User
export const getUserDetails = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let token = req.header("Authorization"),
			verify = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET),
			duration = moment
				.duration(moment((verify as any)?.expAt).diff(moment()))
				.asHours();

		// only a session that is still current is renewed: a replaced one must not renew itself into a current one
		let accesstoken: string | null = null;
		if (duration < 6 && (await sessionIsCurrent(req?.user?._id, token))) {
			accesstoken = createUserToken({
				id: req?.user?._id,
				expAt: moment().add(1, "d"),
				v: req?.user?.tokenVersion,
			});

			await jwtTokenRepository.saveForChannel(
				req?.user?._id,
				req?.userAuth,
				accesstoken
			);
		}

		let user = await userRepository.findProfile(req?.user?._id, true);

		res.json({
			data: user,
			token: accesstoken,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const createUserToken = (user, length?) => {
	return jwt.sign(user, process.env.ACCESS_TOKEN_SECRET, {
		expiresIn: length ? length : "1d",
	});
};

export const confirmEmail2 = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { otp } = req.body;

		// five-digit codes on an open endpoint: only so many wrong ones per address (ISS-0057)
		// counted before the code is looked up, so codes sent together cannot all be tried; a right one is given back
		if (!(await wrongCodes.take(req.ip))) return tooManyWrongCodes(res);

		var otpCheck = await userRepository.findAwaitingActivation(otp);

		// an invitation that was withdrawn before it was used: activating would switch the account back on
		if (!otpCheck || isDisabledStaff(otpCheck))
			return ErrorResponse(res, 404, "Invalid otp", "otp");
		await wrongCodes.release(req.ip);

		if (otpCheck?.privilege === "agent") {
			var password = temporaryPassword();

			// Create salt && hash
			// Encrypt password
			let salt = await bcrypt.genSalt(12);
			// Save password
			var savePassword = await bcrypt.hash(password, salt);
			// Save data in database
		}

		await userRepository.activate(
			otpCheck?._id,
			otpCheck?.privilege === "agent" ? savePassword : otpCheck?.password
		);

		if (otpCheck?.privilege === "agent") {
			try {
				let mailSend = await mailProcessUser({
					...fieldsOf(otpCheck),
					password,
					type: "login",
					subject: "Your login details",
				});

				if (!mailSend && typeof mailSend !== "undefined")
					return ErrorResponse(res, 400, "Technical issue with mailing system");
			} catch (error) {
				await userRepository.revertToPending(otpCheck?._id, {
					token: otpCheck?.token,
					password: otpCheck?.password,
				});
				console.log({ error: error.message });
				if (error) return ErrorResponse(res, 400, error.message);
			}
		}

		// An agent made by the setup wizard (or register-agent) already has its wallet, and its Monnify account.
		// Creating a second wallet broke the unique `user` index, so activation always failed (ISS-0020).
		var newWallet: any = await walletRepository.findByUser(otpCheck?._id);
		const walletExisted = !!newWallet;
		var wallet_id: any = newWallet?.wallet_id;

		if (!walletExisted)
			try {
				newWallet = await openWallet(otpCheck?._id, otpCheck?.telephone);
				wallet_id = newWallet?.wallet_id;
			} catch (error) {
				await walletRepository.remove(newWallet?._id);
				await userRepository.revertToPending(otpCheck?._id, {
					token: otpCheck?.token,
					password: otpCheck?.password,
				});
				console.log({ error: error.message });
				if (error) return ErrorResponse(res, 400, error.message, "wallet");
			}

		if (process.env?.MONNIFY_SECRET_KEY && !walletExisted) {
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
			}
		}

		if (process.env?.MONNIFY_SECRET_KEY && !walletExisted) {
			try {
				let data: any = {
					accountReference: wallet_id,
					accountName: `${otpCheck?.lastName} ${otpCheck?.firstName}`,
					currencyCode: "NGN",
					contractCode: process?.env?.MONNIFY_CONTRACT_CODE,
					customerEmail: otpCheck?.email,
					customerName: `${otpCheck?.lastName} ${otpCheck?.firstName}`,
					getAllAvailableBanks: true,
				};

				var resMon = await axios.post(
					`/api/v2/bank-transfer/reserved-accounts`,
					data,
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
			}
		}

		await userRepository.setWallet(otpCheck?._id, newWallet?._id);

		res.json({
			msg: `Account has been activated!, ${
				otpCheck?.privilege === "agent"
					? "visit your mail for your login details"
					: "you can now enjoy the service"
			}`,
		});
	} catch (error) {
		await userRepository.revertToPending(otpCheck?._id, {
			token: otpCheck?.token,
			password: otpCheck?.password,
		});
		if (process.env?.MONNIFY_SECRET_KEY) {
			if (resMon?.data?.responseBody) {
				await axios.delete(
					`/api/v1/bank-transfer/reserved-accounts/reference/${newWallet?.wallet_id}`,
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
						},
					}
				);
			}
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updateBvn = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"domain"
			);
		// this endpoint answers `{ msg, param }` (the settings form shows `msg`), not the usual `{ error: [...] }`
		const bvn = String(req.body?.bvn ?? "").replace(/\s+/g, "");
		if (!/^\d{11}$/.test(bvn))
			return res
				.status(400)
				.json({ msg: "BVN must be 11 digits", param: "bvn" });

		// somebody ELSE having this BVN is the conflict: saving your own again is fine
		const checkBvn = await userRepository.findByBvnExcept(bvn, req?.user?._id);
		if (checkBvn) {
			return res.status(400).json({ msg: "Bvn already exist", param: "bvn" });
		}

		// With a Monnify reserved account the BVN is verified with Monnify first; without one there is nothing
		// to verify against and it is recorded as given. Every path answers (ISS-0033).
		const wallet = await walletRepository.findByUser(req.user._id);
		if (wallet?.monnifyAccount && process.env?.MONNIFY_SECRET_KEY) {
			const accessToken = await getMonnifyAccessToken();
			if (!accessToken)
				return res.status(500).json({ msg: "BVN Verification Failed" });
			try {
				await axios.put(
					`/api/v1/bank-transfer/reserved-accounts/${wallet?.wallet_id}/kyc-info`,
					{ bvn },
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: { Authorization: `Bearer ${accessToken}` },
					}
				);
			} catch (error) {
				log("error", "bvn.update_failed", {
					status: error.response?.status,
					code: error.response?.data?.responseCode,
					error: error.message,
				});
				return res.status(500).json({ msg: "BVN Verification Failed" });
			}
		}

		await userRepository.setBvn(req.user._id, bvn);
		return res.status(200).json({ msg: `updated successfully` });
	} catch (error) {
		console.log(error.message);
		res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export let mailProcessUser = async (newDev: any): Promise<any> => {
	let mailT = `${process.env.DASHBOARD_ENDPOINT}/${
		newDev?.type === "login" ? "login" : "activate"
	}`;

	let details: any = {
		subject: newDev?.subject ? newDev?.subject : "Account Verification Link",
		fullname:
			newDev?.fullname ||
			[newDev?.firstName, newDev?.lastName].filter(Boolean).join(" "),
		email: newDev?.email,
		url: process.env.DASHBOARD_ENDPOINT ? mailT : undefined,
		// image: `${process.env.BACKEND_ENDPOINT}/Images/logo.png`,
		type: newDev?.type,
		password: newDev?.password,
		token: newDev?.token,
		privilege: newDev?.privilege ? newDev?.privilege : "user",
	};

	await EmailGmail(details);
};

export const resetPasswordUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { email } = req.body;

		if (!validateEmail(email))
			return res
				.status(400)
				.json({ error: [{ msg: "Invalid emails.", param: "email" }] });

		let userData = await userRepository.findByEmail(email);

		// If no user in db
		if (!userData)
			return ErrorResponse(res, 404, "User does not exist", "email");

		var token;
		do {
			token = getUniquePasscode(6);

			var checkToken = await userRepository.findByToken(token);
		} while (checkToken);
		try {
			let mailSend = await mailProcessUser({
				fullname: `${userData?.firstName} ${userData?.lastName}`,
				email,
				token,
				privilege: userData?.privilege,
				subject: "Password Reset",
				type: "reset",
			});

			if (!mailSend && typeof mailSend !== "undefined")
				return ErrorResponse(res, 400, "Technical issue with mailing system");
		} catch (error) {
			console.log({ error: error.message });
			if (error) return ErrorResponse(res, 400, error.message);
		}

		await userRepository.startReset(userData._id, token);

		res.json({
			msg: `Please input the token sent to you`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const validateResetOtp = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { email, otp, password } = req.body;
		const account = String(email ?? "")
			.trim()
			.toLowerCase();

		// counted against the caller's address and against the account before the code is looked up
		if (!(await wrongCodes.take(req.ip))) return tooManyWrongCodes(res);
		if (!(await wrongResetCodes.take(account)))
			return ErrorResponse(
				res,
				429,
				"Too many wrong codes for this account. Please try again tomorrow.",
				"otp"
			);

		let otpCheck = await userRepository.findAwaitingReset(
			email,
			otp,
			new Date(Date.now() - RESET_CODE_MS)
		);

		if (!otpCheck) return ErrorResponse(res, 404, "Invalid otp", "otp");
		await wrongCodes.release(req.ip);
		await wrongResetCodes.succeed(account);

		let errArr = [];

		if (passwordProblem(password))
			errArr.push({ msg: PASSWORD_RULE, param: "password" });

		let isMatch2 = await bcrypt.compare(password, otpCheck?.password);
		// If error
		if (isMatch2)
			errArr.push({
				msg: "Old password and intending new password cannot be the same...",
				param: "password",
			});

		if (errArr.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		// Create salt && hash
		// Encrypt password
		let salt = await bcrypt.genSalt(12);
		// Save password
		let savePassword = await bcrypt.hash(password, salt);
		// Save data in database

		await userRepository.finishReset(otpCheck?._id, savePassword);

		const newActivity = await activityRepository.record({
			user: otpCheck?._id,
			message: `Password reset`,
			reference: otpCheck?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		res.json({
			msg: `Password reset successful`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updateUserLogo = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		var { avatar } = req.body;

		var finalData = [],
			savedData = [],
			errArr = [];

		await dataValidationControl(
			res,
			[avatar],
			finalData,
			savedData,
			errArr,
			"avatar"
		);

		if (errArr.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		await userRepository.setAvatar(req?.user?._id, savedData[0]);

		for (let f = 0; f < savedData.length; f++) {
			try {
				await contentRepository.assign(savedData[f], req?.user?._id);
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}
		}
		// console.log({ reqUser: req?.user });
		if (req?.user?.avatar) await contentRepository.remove(req?.user?.avatar);

		const newActivity = await activityRepository.record({
			user: req?.user?._id,
			message: `Update Avatar`,
			reference: req?.user?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		let user = await userRepository.findProfile(req?.user?._id);
		res.json({ data: user, msg: "Profile picture updated successfully" });
	} catch (error) {
		if (savedData?.length > 0) {
			await removeGeneral([avatar]);
			for (let k = 0; k < savedData?.length; k++) {
				await contentRepository.remove(savedData[k]);
			}
		}
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const updateUserProfile = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { bio, firstName, lastName, date_of_birth, gender } = req.body;

		let findUser = await userRepository.findById(req?.user?._id);

		if (date_of_birth) {
			var date = moment(date_of_birth);
			if (!date.isValid())
				return ErrorResponse(
					res,
					400,
					"Date of birth format not valid",
					"date_of_birth"
				);

			if (moment(date).diff(moment(), "d") > 0)
				return ErrorResponse(
					res,
					400,
					"Date of birth cannot be a future date",
					"date_of_birth"
				);
		}

		await userRepository.updateProfile(req?.user?._id, {
			bio: bio ? bio : findUser?.bio,
			firstName: firstName ? firstName : findUser?.firstName,
			lastName: lastName ? lastName : findUser?.lastName,
			date_of_birth: date_of_birth
				? moment(date_of_birth).add(moment().utcOffset() / 60, "h")
				: findUser?.date_of_birth,
			gender: gender ? gender?.toLowerCase() : findUser?.gender,
		});

		const newActivity = await activityRepository.record({
			user: req?.user?._id,
			message: `Update Profile details`,
			reference: req?.user?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		let user = await userRepository.findProfile(req?.user?._id);
		res.json({ data: user, msg: "Profile updated successfully" });
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export let validateEmail = email => {
	const re =
		/^(([^<>()[\]\\.,;:\s@\"]+(\.[^<>()[\]\\.,;:\s@\"]+)*)|(\".+\"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
	return re.test(email);
};

export const dataValidationControl = async (
	res,
	data,
	finalData,
	savedData,
	err,
	title
) => {
	try {
		for (let i = 0; i < data?.length; i++) {
			if (!data[i]?.url)
				err?.push({
					msg: `Please check your ${
						title ? title : "product"
					} item, File response url  is required`,
					param: "items",
				});
			if (!data[i]?.id)
				err?.push({
					msg: `Please check your ${
						title ? title : "product"
					} item, File response id  is required`,
					param: "items",
				});
			if (!data[i]?.format)
				err?.push({
					msg: `Please check your ${
						title ? title : "product"
					} item, File response format  is required`,
					param: "items",
				});
			if (!data[i]?.type)
				err?.push({
					msg: `Please check your ${
						title ? title : "product"
					} item, File response type  is required`,
					param: "items",
				});
		}

		for (let a = 0; a < data?.length; a++) {
			let datum: any = {
				url: data[a]?.url,
				id: data[a]?.id,
				format: data[a]?.format,
				type: data[a]?.type,
				name: data[a]?.name ? data[a]?.name : "",
			};
			finalData.push(datum);
		}

		if (err?.length > 0) return;

		for (let s = 0; s < finalData?.length; s++) {
			savedData.push(await contentRepository.create({ ...finalData[s] }));
		}
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getReferrals = async (req: ApiRequest, res: ApiResponse) => {
	try {
		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 500,
		};
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		const everyone = seesAllRecords(req?.user) && req?.query?.allCases;

		const { data, total } = await referralRepository.page(
			everyone ? undefined : req?.user?._id,
			req?.query
		);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			data.length
		);

		res.json({
			msg: "Referral retrieved successfully",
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

export const getUsers = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		req.query = {
			...req?.query,
			limit: req?.query?.limit ? req?.query?.limit : 500,
		};

		let { search } = req?.query;

		const { data, total } = await userRepository.pageOfCustomers(
			search,
			req?.query
		);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			data.length
		);

		let main: any = {
			data,
			paginate,
			search,
		};

		res.json(main);
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const getUserTotalAmount = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { notransact } = req?.query;

		let walletValue = [],
			bonusValue = [],
			commissionValue = [],
			referralValue = [],
			transactionValue = [];

		let totalData = await userRepository.withWallets();

		for (let i = 0; i < totalData.length; i++) {
			if (totalData?.[i]?.wallet) {
				walletValue?.push(totalData?.[i]?.wallet?.available);
				bonusValue?.push(totalData?.[i]?.wallet?.bonus);
				commissionValue?.push(totalData?.[i]?.wallet?.commission);
				referralValue?.push(totalData?.[i]?.wallet?.referral);

				if (!notransact) {
					transactionValue?.push(
						await transactionRepository.totalSuccessfulAmount(
							totalData?.[i]?._id
						)
					);
				}
			}
		}

		let wallet = walletValue?.reduce((a, i) => (a += Number(i)), 0);
		let bonus = bonusValue?.reduce((a, i) => (a += Number(i)), 0);
		let commission = commissionValue?.reduce((a, i) => (a += Number(i)), 0);
		let referral = referralValue?.reduce((a, i) => (a += Number(i)), 0);
		let transactions = transactionValue?.reduce((a, i) => (a += Number(i)), 0);

		let main: any = {
			wallet,
			transactions,
			bonus,
			commission,
			referral,
		};

		res.json(main);
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const getUsersWalletPurchase = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { type } = req?.query,
			{ user } = req?.params;

		let typeArr = ["profile", "purchase", "wallet"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 400, null, null, [
				{
					msg: "invalid request type",
					param: "type",
					suggestions: typeArr,
				},
			]);

		let checkId = isValidObjectId(user);
		if (!checkId) return ErrorResponse(res, 400, "User not found", "user");

		let findThisIn = await userRepository.findById(user);

		if (!findThisIn) return ErrorResponse(res, 404, "User not found", "user");

		if (findThisIn?.privilege === "agent")
			return ErrorResponse(res, 404, "User not valid", "user");

		// one person, as the list of all customers shows them: for a role that may not load that list (ISS-0073)
		if (type === "profile")
			return res.json({
				msg: "Profile retrieved successfully",
				data: await userRepository.findForAdmin(user),
			});

		if (type === "purchase")
			var purchaseHistory = await transactionRepository.historyOfUser(user);
		if (type === "wallet")
			var walletHistory = await walletHistoryRepository.topUpsOfUser(user);

		let main: any = {
			msg: `${findThisIn?.lastName} ${type} history retrieved successfully`,
			data: type === "wallet" ? walletHistory : purchaseHistory,
		};

		res.json(main);
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const RegisterAgent = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { firstName, lastName, email, telephone } = req.body;

		let findAgent = await userRepository.findByPrivilege("agent");

		if (findAgent?.length > 0)
			return ErrorResponse(
				res,
				400,
				"This database already has an active agent running its affairs"
			);

		let errArr = [];

		if (!validateEmail(email))
			errArr.push({ msg: "Invalid email", param: "email" });

		const checkEmail = await userRepository.findByEmail(email);
		if (checkEmail) errArr.push({ msg: "Email exist", param: "email" });

		const checkTelephone = await userRepository.findByTelephone(telephone);
		if (checkTelephone)
			errArr.push({ msg: "Telephone number exist", param: "telephone" });

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		var newUser, token;
		do {
			token = getUniquePasscode(5);

			var checkToken = await userRepository.findByToken(token);
		} while (checkToken);

		newUser = await userRepository.create({
			firstName,
			lastName,
			email,
			token,
			telephone,
			// A random, never-shown placeholder: activation (confirmEmail2) replaces it with a generated password
			// that is e-mailed to the agent. (Was the fixed string "@Pass4019".)
			password: randomBytes(24).toString("base64url"),
			privilege: "agent",
		});

		try {
			var newWallet = await openWallet(newUser?._id, telephone);
			var wallet_id = newWallet?.wallet_id;
		} catch (error) {
			await walletRepository.remove(newWallet?._id);
			await userRepository.remove(newUser?._id);
			console.log({ error: error.message });
			if (error) return ErrorResponse(res, 400, error.message);
		}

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
				await walletRepository.remove(newWallet?._id);
				await userRepository.remove(newUser?._id);
				console.log({ error: error.message });
				console.log({ errorAPIMonnify: error.response?.data });
				return ErrorResponse(
					res,
					400,
					error?.response?.data?.error_description
						? error?.response?.data?.error_description
						: error?.message
				);
			}

			try {
				let data: any = {
					accountReference: wallet_id,
					accountName: `${lastName} ${firstName}`,
					currencyCode: "NGN",
					contractCode: process?.env?.MONNIFY_CONTRACT_CODE,
					customerEmail: email,
					customerName: `${lastName} ${firstName}`,
					getAllAvailableBanks: true,
				};

				var resMon = await axios.post(
					`/api/v2/bank-transfer/reserved-accounts`,
					data,
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
						},
					}
				);
			} catch (error) {
				await walletRepository.remove(newWallet?._id);
				await userRepository.remove(newUser?._id);
				console.log({ error: error.message });
				console.log({ errorAPIMonnify: error.response?.data });
				return ErrorResponse(
					res,
					400,
					error?.response?.data?.responseMessage
						? error?.response?.data?.responseMessage
						: error?.message
				);
			}
		}

		// if (process.env?.PAYSTACK_KEY) {
		// 	try {
		// 		let data = {
		// 			email,
		// 			first_name: firstName,
		// 			last_name: lastName,
		// 			phone: telephone,
		// 			preferred_bank: process?.env?.PAYSTACK_BANK
		// 				? process?.env?.PAYSTACK_BANK
		// 				: "test-bank",
		// 			country: "NG",
		// 		};
		// 		console.log({ data });

		// 		var resPay = await axios.post(
		// 			`/dedicated_account/assign`,
		// 			{ ...data },
		// 			{
		// 				baseURL: "https://api.paystack.co",
		// 				headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
		// 			}
		// 		);
		// 	} catch (error) {
		// 		await walletRepository.remove(newWallet?._id);
		// 		await userRepository.remove(newUser?._id);
		// 		console.log({ error: error.message });
		// 		console.log({ errorAPIPaystack: error.response?.data });
		// 		return ErrorResponse(
		// 			res,
		// 			400,
		// 			error?.response?.data?.data?.message
		// 				? error?.response?.data?.data?.message
		// 				: error?.response?.data?.message
		// 				? error?.response?.data?.message
		// 				: error?.message
		// 		);
		// 	}
		// }

		try {
			let mailSend = await mailProcessUser({
				...fieldsOf(newUser),
			});

			if (!mailSend && typeof mailSend !== "undefined")
				return ErrorResponse(res, 400, "Technical issue with mailing system");
		} catch (error) {
			await userRepository.remove(newUser?._id);
			await walletRepository.remove(newWallet?._id);

			if (process.env?.MONNIFY_SECRET_KEY) {
				await axios.delete(
					`/api/v1/bank-transfer/reserved-accounts/reference/${newWallet?.wallet_id}`,
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
						},
					}
				);
			}
			// if (process.env?.PAYSTACK_KEY)
			// 	if (resPay && resPay?.data?.data) {
			// 		try {
			// 			var resCus = await axios.get(`/customer/${req?.user?.email}`, {
			// 				baseURL: "https://api.paystack.co",
			// 				headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
			// 			});
			// 		} catch (error) {
			// 			console.log({ error: error.message });
			// 			console.log({ errorAPIPaystack: error.response?.data });
			// 			return ErrorResponse(
			// 				res,
			// 				400,
			// 				error?.response?.data?.data?.message
			// 					? error?.response?.data?.data?.message
			// 					: error?.response?.data?.message
			// 					? error?.response?.data?.message
			// 					: error?.message
			// 			);
			// 		}

			// 		try {
			// 			await axios.delete(
			// 				`/dedicated_account/${resCus?.data?.data?.dedicated_account?.id}`,
			// 				{
			// 					baseURL: "https://api.paystack.co",
			// 					headers: {
			// 						Authorization: `Bearer ${process.env?.PAYSTACK_KEY}`,
			// 					},
			// 				}
			// 			);
			// 		} catch (error) {
			// 			console.log({ error: error.message });
			// 			console.log({ errorAPIPaystack: error.response?.data });
			// 			return ErrorResponse(
			// 				res,
			// 				400,
			// 				error?.response?.data?.data?.message
			// 					? error?.response?.data?.data?.message
			// 					: error?.response?.data?.message
			// 					? error?.response?.data?.message
			// 					: error?.message
			// 			);
			// 		}
			// 	}

			console.log({ error: error.message });
			if (error) return ErrorResponse(res, 400, error.message);
		}

		res.status(201).json({
			status: "Okay",
			msg: `If email exist, user should visit mail to verify account`,
		});
	} catch (error) {
		console.log(error.message);
		await userRepository.remove(newUser?._id);
		await walletRepository.remove(newWallet?._id);

		if (process.env?.MONNIFY_SECRET_KEY) {
			if (resMon?.data?.responseBody) {
				await axios.delete(
					`/api/v1/bank-transfer/reserved-accounts/reference/${newWallet?.wallet_id}`,
					{
						baseURL: process?.env?.MONNIFY_API_ENDPOINT,
						headers: {
							Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
						},
					}
				);
			}
		}
		// if (process.env?.PAYSTACK_KEY) {
		// 	if (resPay && resPay?.data?.data) {
		// 		try {
		// 			var resCus = await axios.get(`/customer/${req?.user?.email}`, {
		// 				baseURL: "https://api.paystack.co",
		// 				headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
		// 			});
		// 		} catch (error) {
		// 			console.log({ error: error.message });
		// 			console.log({ errorAPIPaystack: error.response?.data });
		// 			return ErrorResponse(
		// 				res,
		// 				400,
		// 				error?.response?.data?.data?.message
		// 					? error?.response?.data?.data?.message
		// 					: error?.response?.data?.message
		// 					? error?.response?.data?.message
		// 					: error?.message
		// 			);
		// 		}

		// 		try {
		// 			await axios.delete(
		// 				`/dedicated_account/${resCus?.data?.data?.dedicated_account?.id}`,
		// 				{
		// 					baseURL: "https://api.paystack.co",
		// 					headers: { Authorization: `Bearer ${process.env?.PAYSTACK_KEY}` },
		// 				}
		// 			);
		// 		} catch (error) {
		// 			console.log({ error: error.message });
		// 			console.log({ errorAPIPaystack: error.response?.data });
		// 			return ErrorResponse(
		// 				res,
		// 				400,
		// 				error?.response?.data?.data?.message
		// 					? error?.response?.data?.data?.message
		// 					: error?.response?.data?.message
		// 					? error?.response?.data?.message
		// 					: error?.message
		// 			);
		// 		}
		// 	}
		// }

		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updatePassword = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { oldPassword, newPassword } = req.body;
		let userData = await userRepository.findById(req?.user?._id);
		// Know user found by email, comparing password
		let isMatch = await bcrypt.compare(oldPassword, userData.password);
		let errArr = [];
		// If error
		if (!isMatch)
			errArr.push({
				msg: "Invalid old password...",
				param: "oldPassword",
			});

		if (passwordProblem(newPassword))
			errArr.push({ msg: PASSWORD_RULE, param: "newPassword" });

		let isMatch2 = await bcrypt.compare(newPassword, userData.password);

		// If error
		if (isMatch2)
			errArr.push({
				msg: "Old password and intending new password cannot be the same...",
				param: "newPassword",
			});

		if (errArr.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		// Create salt && hash
		// Encrypt password
		let salt = await bcrypt.genSalt(12);
		// Save password
		let savePassword = await bcrypt.hash(newPassword, salt);
		// Save data in database

		// every sign-in made before this ends; the device that made the change is given a new one
		const changed = await userRepository.setPassword(
			req?.user?._id,
			savePassword
		);
		const accesstoken = createUserToken({
			id: req?.user?._id,
			expAt: moment().add(1, "d"),
			v: changed?.tokenVersion,
		});
		await jwtTokenRepository.saveForChannel(
			req?.user?._id,
			req?.userAuth,
			accesstoken
		);

		const newActivity = await activityRepository.record({
			user: req?.user?._id,
			message: `Update Password`,
			reference: req?.user?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		res.json({ msg: "Password updated successfully", token: accesstoken });
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const suspendRestoreUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { user } = req?.params;

		let checkId = isValidObjectId(user);
		if (!checkId) return ErrorResponse(res, 400, "User not found", "user");

		let findThisIn = await userRepository.findById(user);

		if (!findThisIn) return ErrorResponse(res, 404, "User not found", "user");

		if (findThisIn?.privilege === "agent")
			return ErrorResponse(res, 404, "User not valid", "user");

		await userRepository.setStatus(user, !findThisIn?.status);

		let data = await userRepository.findForAdmin(user);

		const newActivity = await activityRepository.record({
			user: req?.user?._id,
			message: `${!findThisIn?.status ? "activated" : "suspended"} ${
				data?.firstName
			} ${findThisIn?.lastName} account`,
			reference: data?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
		});

		res.json({
			msg: `User ${!findThisIn?.status ? "activated" : "suspended"}`,
			data,
		});
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const switchUserAgentUser = async (
	req: ApiRequest,
	res: ApiResponse
) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { user } = req?.params,
			{ type } = req?.query,
			typeArr = ["user", "reseller", "topuser"];

		if (!typeArr?.includes(type))
			return ErrorResponse(res, 400, null, null, [
				{
					msg: "Privilege request not a valid privilege",
					param: "privilege",
					suggestions: typeArr,
				},
			]);

		let checkId = isValidObjectId(user);
		if (!checkId) return ErrorResponse(res, 404, "User not found", "user");

		let findThisIn = await userRepository.findById(user);

		if (!findThisIn) return ErrorResponse(res, 404, "User not found", "user");

		if (findThisIn?.privilege === "agent")
			return ErrorResponse(res, 400, "User not valid", "user");

		await userRepository.setPrivilege(user, type);

		let data = await userRepository.findForAdmin(user);

		const newActivity = await activityRepository.record({
			user: req?.user?._id,
			message: `switched ${data?.firstName} ${findThisIn?.lastName} account to ${type}`,
			reference: data?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
		});

		res.json({
			msg: `User switched to ${type}`,
			data,
		});
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export const getAllUsers = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userDomain === "test")
			return ErrorResponse(
				res,
				400,
				"This service is not available for test channel",
				"domain"
			);
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service is not available for api channel",
				"auth"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { search } = req?.query;

		let totalData = await userRepository.allCustomers(search);

		let main: any = {
			result: totalData?.length,
			data: totalData,
			search,
		};

		res.json(main);
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};
export const addBankManual = async (req: ApiRequest, res: ApiResponse) => {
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
		let { account_number, bank_code, bank_name } = req?.body;

		let checkBank = await manualAccountRepository.findByAccount(
			bank_code,
			account_number
		);

		if (checkBank)
			return ErrorResponse(
				res,
				400,
				"This account number has already been added",
				"account_number"
			);

		try {
			var res1 = await axios.get(
				`/bank/resolve?account_number=${account_number}&bank_code=${bank_code}`,
				{
					baseURL: paystackBaseUrl(),
					headers: { Authorization: `Bearer ${process.env.TEMP_PAYSTACK_KEY}` },
				}
			);
		} catch (error) {
			console.log({ error: error.response?.data });
			return ErrorResponse(
				res,
				400,
				error?.response?.data?.message
					? error?.response?.data?.message
					: error?.message
			);
		}

		var newBank = await manualAccountRepository.create({
			bank_code,
			bank_name,
			user: req?.user?._id,
			account_name: res1?.data?.data?.account_name,
			account_number: res1?.data?.data?.account_number,
		});

		res.json({ msg: "Account number added successfully", data: newBank });
	} catch (error) {
		if (newBank) {
			await manualAccountRepository.remove(newBank?._id);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteBankManual = async (req: ApiRequest, res: ApiResponse) => {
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
		let { id } = req?.query;

		let checkId = isValidObjectId(id);

		if (!checkId) return ErrorResponse(res, 400, "Invalid update id", "id");

		let findId = await manualAccountRepository.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Bank data not found", "id");

		await manualAccountRepository.remove(id);

		res.json({
			msg: `${findId?.bank_name} ${findId?.account_number} deleted successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getBankManual = async (req: ApiRequest, res: ApiResponse) => {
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

		let data = await manualAccountRepository.list();

		res.json({ msg: `Bank deleted successfully`, data });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const resetActivities = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { type } = req?.query,
			{ user } = req?.params,
			{ telephone, email } = req?.body;
		let typeArr = ["password", "wallet", "login", "details"];

		if (!typeArr?.includes(type?.toLowerCase()))
			return ErrorResponse(res, 400, null, null, [
				{ msg: "Reset Activity not valid", param: "type", values: typeArr },
			]);

		let checkUser = isValidObjectId(user);
		if (!checkUser) return ErrorResponse(res, 400, "User not found", "user");

		let findUser = await userRepository.findById(user);
		if (!findUser) return ErrorResponse(res, 400, "User not found", "user");

		// Whoever can change an account's e-mail and then have its password sent there owns the account. So nobody
		// does this to somebody else who works for the site, and an employee does not change contact details.
		if (
			findUser?.privilege === "agent" &&
			(isEmployee(req?.user) || String(findUser._id) !== String(req?.user?._id))
		)
			return ErrorResponse(
				res,
				403,
				"This cannot be done to a staff account",
				"user"
			);
		if (isEmployee(req?.user) && type?.toLowerCase() === "details")
			return ErrorResponse(
				res,
				403,
				"Only an administrator can change a customer's email or telephone",
				"type"
			);

		let message = type;

		if (type?.toLowerCase() === "login") {
			await loginAttemptRepository.removeForUser(user);
			message = "Login deactivation";
		}

		if (type?.toLowerCase() === "wallet") {
			await walletRepository.clearPin(user);
			message = "Wallet pin deactivation";
		}

		if (type?.toLowerCase() === "password") {
			var password = temporaryPassword();

			// Create salt && hash
			// Encrypt password
			let salt = await bcrypt.genSalt(12);
			// Save password
			var savePassword = await bcrypt.hash(password, salt);
			// Save data in database

			try {
				let mailSend = await mailProcessUser({
					...fieldsOf(findUser),
					password,
					type: "login",
					subject: "Your login details",
				});

				if (!mailSend && typeof mailSend !== "undefined")
					return ErrorResponse(res, 400, "Technical issue with mailing system");
			} catch (error) {
				console.log({ error: error.message });
				if (error) return ErrorResponse(res, 400, error.message);
			}
			await userRepository.setPassword(user, savePassword);
			message = `New Password sent to ${findUser?.email}, password`;
		}

		if (type?.toLowerCase() === "details") {
			let msg1 = "",
				msg2 = "";
			if (telephone) {
				let errArr = [];
				const checkTelephone = await userRepository.findByTelephone(telephone);
				if (
					checkTelephone &&
					checkTelephone?._id?.toString() !== user?.toString()
				)
					return ErrorResponse(res, 400, "Telephone number exist", "telephone");

				if (telephone?.startsWith("234"))
					errArr.push({
						msg: "Telephone number should start with 0 digit",
						param: "telephone",
					});
				if (telephone?.startsWith("+"))
					errArr.push({
						msg: "Telephone number should start with 0 digit",
						param: "telephone",
					});

				if (telephone?.length !== 11)
					errArr.push({
						msg: "Telephone number should be 11 digit long",
						param: "telephone",
					});

				if (telephone?.split("")[0]?.toString() !== "0")
					errArr.push({
						msg: "Telephone number should start with 0 digit",
						param: "telephone",
					});

				if (errArr?.length > 0)
					return ErrorResponse(res, 400, null, null, errArr);

				await userRepository.setContact(user, { telephone });
				msg1 = "Telephone, ";
			}
			if (email) {
				if (!validateEmail(email))
					return ErrorResponse(res, 400, "Invalid email", "email");
				const checkEmail = await userRepository.findByEmail(
					email?.toLowerCase()
				);
				if (checkEmail && checkEmail?._id?.toString() !== user?.toString())
					return ErrorResponse(res, 400, "Email exist", "email");

				await userRepository.setContact(user, { email: email?.toLowerCase() });

				msg2 = "Email, ";
			}

			message = `${msg1} ${msg2} details`;
		}

		const newActivity = await activityRepository.record({
			user: req?.user?._id,
			message: `reset ${message} for ${findUser?.lastName} ${findUser?.firstName}`,
			domain: req?.userDomain,
			reference: findUser?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
		});

		let data = await userRepository.findForAdmin(user);

		res.json({ msg: `${message} reset completed successfully`, data });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		if (req?.userAuth === "api")
			return ErrorResponse(
				res,
				400,
				"This service not available for api channel",
				"domain"
			);
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});
		let { user } = req?.params;

		let checkUser = isValidObjectId(user);
		if (!checkUser) return ErrorResponse(res, 400, "User not found", "user");

		let findUser = await userRepository.findById(user);
		if (!findUser) return ErrorResponse(res, 400, "User not found", "user");

		if (isProtectedAccount(findUser))
			return ErrorResponse(
				res,
				400,
				"Admins' cannot be deleted, please contact the developer",
				"user"
			);

		let newWallet = await walletRepository.findByUser(user);
		if (newWallet?.monnifyAccount) {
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
				}

				if (resAuth?.data?.responseBody?.accessToken) {
					await axios.delete(
						`/api/v1/bank-transfer/reserved-accounts/reference/${newWallet?.wallet_id}`,
						{
							baseURL: process?.env?.MONNIFY_API_ENDPOINT,
							headers: {
								Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
							},
						}
					);
				}
			}
		}

		await walletRepository.remove(newWallet?._id);

		await userRepository.remove(user);

		// The record of the deletion keeps who the person was, but never their password hash or e-mail code
		// (the activity log is not a place for secrets, and nobody should read a deleted person's hash from it).
		const { password: _hash, token: _code, ...snapshot } = snapshotOf(findUser);

		const newActivity = await activityRepository.record({
			user: req?.user?._id,
			message: `deleted ${findUser?.privilege} ${findUser?.lastName} ${findUser?.firstName} account`,
			domain: req?.userDomain,
			reference: findUser?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
			data: snapshot,
		});

		res.json({
			msg: `${newActivity?.message} deletion completed successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const resendOtp = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { email } = req.body;

		if (!validateEmail(email))
			return res
				.status(400)
				.json({ error: [{ msg: "Invalid emails.", param: "email" }] });

		let userData = await userRepository.findByEmail(email?.toLowerCase());

		// If no user in db
		if (!userData)
			return ErrorResponse(res, 404, "User does not exist", "email");

		if (userData?.isEmailVerified)
			return ErrorResponse(res, 400, "User Email already verified", "email");

		var token;
		do {
			token = getUniquePasscode(5);

			var checkToken = await userRepository.findByToken(token);
		} while (checkToken);
		try {
			let mailSend = await mailProcessUser({
				fullname: `${userData?.firstName} ${userData?.lastName}`,
				email,
				token,
				subject: "Account Verification Token Resend",
			});

			if (!mailSend && typeof mailSend !== "undefined")
				return ErrorResponse(res, 400, "Technical issue with mailing system");
		} catch (error) {
			console.log({ error: error.message });
			if (error) return ErrorResponse(res, 400, error.message);
		}

		await userRepository.setToken(userData._id, token);

		res.json({
			msg: `Please input the token sent to you`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

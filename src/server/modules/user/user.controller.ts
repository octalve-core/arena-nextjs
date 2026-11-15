import type { ApiRequest, ApiResponse } from "../../http/types";
import bcrypt from "bcryptjs";
import moment from "moment";
import { validationResult } from "express-validator";
import {
	APIfeatures,
	ErrorResponse,
	getUniquePasscode,
	pagination,
} from "../../lib/api-helpers";
import UserModel from "../../models/user.model";
import LoginModel from "../../models/login.model";
import jwt from "jsonwebtoken";
import ContentModel from "../../models/content.model";
import { removeGeneral } from "../file/file.routes";
import { EmailGmail } from "../../lib/mailer";
import { randomBytes } from "node:crypto";
import WalletModel from "../../models/wallet.model";
import axios from "axios";
import TransactionModel from "../../models/transaction.model";
import WalletHistory from "../../models/wallet-history.model";
import { isValidObjectId } from "../../middleware/auth";
import UseCaseModel from "../../models/use-case.model";
import JwtToken from "../../models/jwt-token.model";
import { getSerialNo } from "../data/data.controller";
import ManualAccountModel from "../../models/manual-account.model";
import ReferralModel from "../../models/referral.model";
import { client } from "../../lib/cache";
import ActivityModel from "../../models/activity.model";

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

export const RegisterUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		var usecase = await UseCaseModel.findOne();
		if (!usecase) {
			usecase = await UseCaseModel.create({});
		}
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

		const checkEmail = await UserModel.findOne({ email: email?.toLowerCase() });
		if (checkEmail) errArr.push({ msg: "Email exist", param: "email" });

		const checkBvn = await UserModel.findOne({ bvn: bvn?.replace(/\s+/g, "") });
		if (checkBvn) errArr.push({ msg: "BVN already exist", param: "email" });

		const checkTelephone = normalizedTelephone
			? await UserModel.findOne({ telephone: normalizedTelephone })
			: null;
		if (checkTelephone)
			errArr.push({ msg: "Telephone number exist", param: "telephone" });

		if (password.length < 6)
			errArr.push({
				msg: `${password}, Password length required of minimum length of 6...`,
				param: "password",
			});

		if (
			!/\d/.test(password) ||
			!/[`!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~]/.test(password)
		)
			errArr.push({
				msg: `${password}, Password must have at least a number and a special character`,
				param: "password",
			});

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		const monnifyAccessToken = await getMonnifyAccessToken();

		if (monnifyAccessToken && process.env.NODE_ENV === "production") {
			try {
				let data: any = {
					bvn: bvn,
					name: `${firstName} ${lastName}`.trim(),
					dateOfBirth: dateOfBirth,
					mobileNo: telephone.replace(/\s+/g, ""),
				};
				console.log(data.mobileNo);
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

				console.log("BVN Verification Response:", bvnAuth);

				if (
					bvnAuth?.data?.responseCode !== "00" &&
					bvnAuth?.data?.responseMessage?.toLowerCase() !== "success"
				) {
					console.log("BVN validation failed:", bvnAuth?.data);
					return res.status(400).json({
						msg: "Invalid BVN",
						details: bvnAuth?.data?.responseMessage,
					});
				}
			} catch (error) {
				console.log("BVN Verification Error:", error.message);
				console.log(
					"Error Response Data:",
					JSON.stringify(error.response?.data, null, 2)
				);
				console.log("Full Error:", error);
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

			var checkToken = await UserModel.findOne({ token });
		} while (checkToken);
		do {
			referralCode = getUniquePasscode(5, "a");

			var checkReferral = await UserModel.findOne({
				referralCode: referralCode?.toUpperCase(),
			});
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

		newUser = new UserModel(
			usecase?.[0]?.otpRegistration !== "enable"
				? {
						...datumm,
						isEmailVerified: true,
						status: true,
						statusText: "activated",
						case: "direct",
					}
				: { ...datumm, token }
		);

		await newUser.save();
		if (usecase?.[0]?.otpRegistration === "enable") {
			try {
				let mailSend = await mailProcessUser({
					...newUser?._doc,
					fullname: `${lastName} ${firstName}`,
				});

				if (!mailSend && typeof mailSend !== "undefined")
					return ErrorResponse(res, 400, "Technical issue with mailing system");
			} catch (error) {
				await UserModel.findByIdAndDelete(newUser?._id);
				await WalletModel.findByIdAndDelete(newWallet?._id);

				console.log({ error: error.message });
				if (error) return ErrorResponse(res, 400, error.message, "mail");
			}
		}
		if (usecase?.[0]?.otpRegistration !== "enable") {
			try {
				var levelCheck = 1;
				do {
					var wallet_id =
						levelCheck === 1
							? telephone
									?.replace(/" "/g, "")
									?.slice(telephone?.replace(/" "/g, "")?.length - 10)
							: getUniquePasscode(10);

					var checkWalletId = await WalletModel.findOne({ wallet_id });
					levelCheck = levelCheck + 1;
				} while (checkWalletId);

				var newWallet = new WalletModel({
					user: newUser?._id,
					wallet_id,
				});
				await newWallet.save();
			} catch (error) {
				await WalletModel.findByIdAndDelete(newWallet?._id);
				await UserModel.findByIdAndDelete(newUser?._id, { new: true });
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

					console.log(resMon);
					if (resMon.data.responseMessage !== "success") {
						// Monnify account creation failed
						await UserModel.findByIdAndDelete(newUser?._id);
						return res
							.status(500)
							.json({ msg: "Monnify Account Creation Failed" });
					}

					await UserModel.findByIdAndUpdate(
						newUser?._id,
						{ wallet: newWallet?._id },
						{ new: true }
					);
				} catch (error) {
					console.log({ error: error.message });
					await UserModel.findByIdAndDelete(newUser?._id);
					console.log({ errorAPIMonnify: error.response?.data });
					return res.status(500).json({
						error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
					});
				}
			}
		}

		if (referral) {
			let findReferral = await UserModel.findOne({
				referralCode: referral?.toUpperCase(),
			});

			if (findReferral) {
				let newRefer = new ReferralModel({
					user: newUser?._id,
					referee: findReferral?._id,
				});

				await newRefer?.save();
			}
		}

		let findAdmin = await UserModel.find({
			isAdmin: true,
			email: { $nin: ["ifeoluwabk4ever@gmail.com"] },
		});

		let sendEmails = findAdmin?.map(item => item?.email);

		if (sendEmails?.length > 0) {
			try {
				await mailProcessUser({
					...newUser?._doc,
					fullname: `${lastName} ${firstName}`,
					email: sendEmails,
					type: "new_reg_user",
					subject: "New User Notification",
					Cemail: newUser?.email,
				});
			} catch (error) {}
		}

		console.log({ token, email }, "registration");
		res.status(201).json({
			status: "Okay",
			msg: `Welcome ${lastName} ${firstName} ${
				usecase?.[0]?.otpRegistration !== "enable"
					? "please login to continue"
					: ", please visit your mail to verify your account"
			}`,
			data: usecase?.[0]?.otpRegistration,
		});
	} catch (error) {
		if (usecase?.[0]?.otpRegistration !== "enable") {
			if (process.env?.MONNIFY_SECRET_KEY) {
				if (resMon?.data?.responseBody) {
					await axios.delete(
						`/api/v1/bank-transfer/reserved-accounts/reference/${newWallet?.wallet_id}`,
						{
							baseURL: process?.env?.MONNIFY_API_ENDPOINT,
							headers: {
								// @ts-expect-error LEGACY BUG: variable is undefined/uninitialised here; throws ReferenceError at runtime (see docs/issues)
								Authorization: `Bearer ${monnifyAccessToken}`,
							},
						}
					);
				}
			}
		}
		console.log(error.message);
		await UserModel.findByIdAndDelete(newUser?._id);
		res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};
// @route POST /api/v1.1/user/login
// @desc Login User
// @access Public User
export const LoginUser = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		// local-password @Pass4019

		let { email, password } = req.body;

		let userData = await UserModel.findOne({
			$or: [{ telephone: email }, { email: email?.toLowerCase() }],
		});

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

		// Know user found by email, comparing password
		let isMatch = await bcrypt.compare(password, userData.password);
		let findLogin = await LoginModel.findOne({ user: userData?._id });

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
					400,
					`Your account is currently suspended due to too many attempt... try again in ${coundownTimer(
						findLogin?.duration
					)}. Or you contact admin for a resolution`,
					"login"
				);
			}
		}

		// If error
		if (!isMatch) {
			if (findLogin) {
				await LoginModel.findByIdAndUpdate(
					findLogin?._id,
					{
						attempt: findLogin?.attempt + 1,
					},
					{ new: true }
				);
			} else {
				findLogin = new LoginModel({
					user: userData?._id,
					userPath: "User",
					attempt: 1,
				});

				await findLogin.save();
			}

			if (Number(findLogin?.attempt) + 1 >= 5) {
				await LoginModel.findByIdAndUpdate(
					findLogin?._id,
					{
						status: false,
						statusText: "suspended",
						duration: moment().add(3, "h"),
					},
					{ new: true }
				);
				return ErrorResponse(
					res,
					400,
					`Your account is currently suspended due to too many attempt... try again in ${coundownTimer(
						moment().add(3, "h")
					)}. Or you contact admin for a resolution`,
					"login"
				);
			} else
				return ErrorResponse(
					res,
					400,
					`Invalid password...${
						5 - (findLogin?.attempt + 1)
					} attempt remaining`,
					"password"
				);
		}

		// If login success, create accesstoken
		const accesstoken = createUserToken({
			id: userData._id,
			expAt: moment().add(1, "d"),
		});
		await UserModel.findOneAndUpdate(
			{ _id: userData._id },
			{ lastVisited: Date.now() }
		);

		await LoginModel.findOneAndUpdate(
			{ user: userData?._id },
			{ attempt: 0 },
			{ new: true }
		);

		let userJwt = await JwtToken.findOne({
			user: userData?._id,
			channel: req?.userAuth,
		});

		if (userJwt) {
			await JwtToken.findByIdAndUpdate(
				userJwt?._id,
				{ token: accesstoken },
				{ new: true }
			);
		} else {
			let newJwt = new JwtToken({
				user: userData?._id,
				token: accesstoken,
				channel: req?.userAuth,
			});

			await newJwt.save();
		}

		let newActivity = new ActivityModel({
			user: userData?._id,
			message: `Successful Login`,
			reference: userData?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: userData?.isAdmin,
		});

		await newActivity?.save();

		let user = await UserModel.findById(userData?._id)
			.select(
				"firstName active lastName email avatar slug telephone privilege isEmailVerified lastVisited gender bio"
			)
			.populate({
				path: "avatar",
				select: "url format type",
				strictPopulate: false,
			});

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

		if (duration < 6) {
			var accesstoken = createUserToken({
				id: req?.user?._id,
				expAt: moment().add(1, "d"),
			});

			let userJwt = await JwtToken.findOne({
				user: req?.user?._id,
				channel: req?.userAuth,
			});

			if (userJwt) {
				await JwtToken.findByIdAndUpdate(
					userJwt?._id,
					{ token: accesstoken },
					{ new: true }
				);
			} else {
				let newJwt = new JwtToken({
					user: req?.user?._id,
					token: accesstoken,
					channel: req?.userAuth,
				});

				await newJwt.save();
			}
		}

		let user = await UserModel.findById(req?.user?._id)
			.select(
				"firstName active lastName email avatar slug telephone privilege isEmailVerified lastVisited gender bio referralCode isAdmin"
			)
			.populate({
				path: "avatar",
				select: "url format type",
				strictPopulate: false,
			});

		res.json({
			data: user,
			token: duration < 6 ? accesstoken : null,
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

// @route GET /api/v1.1/user/activate/:email/:id
// @desc Confirm User Mail Account
// @access Public User
export const confirmEmail = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { otp } = req.body;

		var otpCheck = await UserModel.findOne({
			token: otp,
		});

		if (!otpCheck) return ErrorResponse(res, 404, "Invalid otp", "otp");

		let getP = getUniquePasscode(),
			password = `@Pass${getP}`;

		// Create salt && hash
		// Encrypt password
		let salt = await bcrypt.genSalt(12);
		// Save password
		let savePassword = await bcrypt.hash(password, salt);
		// Save data in database
		console.log({ password, email: otpCheck?.email });
		await UserModel.findByIdAndUpdate(
			otpCheck?._id,
			{
				password: savePassword,
				isEmailVerified: true,
				token: "",
			},
			{ new: true }
		);

		try {
			let mailSend = await mailProcessUser({
				// @ts-expect-error LEGACY BUG: variable is undefined/uninitialised here; throws ReferenceError at runtime (see docs/issues)
				...newUser?._doc,
				password,
				type: "login",
				subject: "Your login details",
			});

			if (!mailSend && typeof mailSend !== "undefined")
				return ErrorResponse(res, 400, "Technical issue with mailing system");
		} catch (error) {
			await UserModel.findByIdAndUpdate(
				otpCheck?._id,
				{
					isEmailVerified: false,
					token: otpCheck?.token,
				},
				{ new: true }
			);
			console.log({ error: error.message });
			if (error) return ErrorResponse(res, 400, error.message);
		}

		res.json({
			msg: "Account has been activated!, visit your mail for your login details",
		});
	} catch (error) {
		await UserModel.findByIdAndUpdate(
			otpCheck?._id,
			{
				isEmailVerified: false,
				token: otpCheck?.token,
			},
			{ new: true }
		);
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const confirmEmail2 = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { otp } = req.body;

		var otpCheck = await UserModel.findOne({
			token: otp,
		});

		if (!otpCheck) return ErrorResponse(res, 404, "Invalid otp", "otp");

		if (otpCheck?.privilege === "agent") {
			var getP = getUniquePasscode(),
				password = `@Pass${getP}`;

			// Create salt && hash
			// Encrypt password
			let salt = await bcrypt.genSalt(12);
			// Save password
			var savePassword = await bcrypt.hash(password, salt);
			// Save data in database
		}

		await UserModel.findByIdAndUpdate(
			otpCheck?._id,
			{
				isEmailVerified: true,
				token: "",
				status: true,
				statusText: "activated",
				password:
					otpCheck?.privilege === "agent" ? savePassword : otpCheck?.password,
			},
			{ new: true }
		);

		if (otpCheck?.privilege === "agent") {
			try {
				let mailSend = await mailProcessUser({
					...otpCheck?._doc,
					password,
					type: "login",
					subject: "Your login details",
				});

				if (!mailSend && typeof mailSend !== "undefined")
					return ErrorResponse(res, 400, "Technical issue with mailing system");
			} catch (error) {
				await UserModel.findByIdAndUpdate(
					otpCheck?._id,
					{
						isEmailVerified: false,
						token: otpCheck?.token,
						password: otpCheck?.password,
						status: false,
						statusText: "pending",
					},
					{ new: true }
				);
				console.log({ error: error.message });
				if (error) return ErrorResponse(res, 400, error.message);
			}
		}

		// An agent made by the setup wizard (or register-agent) already has its wallet, and its Monnify account.
		// Creating a second wallet broke the unique `user` index, so activation always failed (ISS-0020).
		var newWallet: any = await WalletModel.findOne({ user: otpCheck?._id });
		const walletExisted = !!newWallet;
		var wallet_id: any = newWallet?.wallet_id;

		if (!walletExisted)
			try {
				var levelCheck = 1;
				do {
					wallet_id =
						levelCheck === 1 && otpCheck?.telephone
							? otpCheck?.telephone?.slice(otpCheck?.telephone?.length - 10)
							: getUniquePasscode(10);

					var checkWalletId = await WalletModel.findOne({ wallet_id });
					levelCheck = levelCheck + 1;
				} while (checkWalletId);

				newWallet = new WalletModel({
					user: otpCheck?._id,
					wallet_id,
				});
				await newWallet.save();
			} catch (error) {
				await WalletModel.findByIdAndDelete(newWallet?._id);
				await UserModel.findByIdAndUpdate(
					otpCheck?._id,
					{
						isEmailVerified: false,
						token: otpCheck?.token,
						status: false,
						statusText: "pending",
						password: otpCheck?.password,
					},
					{ new: true }
				);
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

		await UserModel.findByIdAndUpdate(
			otpCheck?._id,
			{ wallet: newWallet?._id },
			{ new: true }
		);

		res.json({
			msg: `Account has been activated!, ${
				otpCheck?.privilege === "agent"
					? "visit your mail for your login details"
					: "you can now enjoy the service"
			}`,
		});
	} catch (error) {
		await UserModel.findByIdAndUpdate(
			otpCheck?._id,
			{
				isEmailVerified: false,
				token: otpCheck?.token,
				status: false,
				statusText: "pending",
				password: otpCheck?.password,
			},
			{ new: true }
		);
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
		let { bvn } = req.body;

		const checkBvn = await UserModel.findOne({ bvn: bvn?.replace(/\s+/g, "") });
		if (checkBvn) {
			return res.status(400).json({ msg: "Bvn already exist", param: "bvn" });
		}
		let user = await UserModel.findOne({ _id: req.user._id }).populate({
			path: "wallet",
			model: "Wallet",
		});

		let newWallet = await WalletModel.findOne({ _id: user.wallet._id });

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
					try {
						await axios.put(
							`/api/v1/bank-transfer/reserved-accounts/${newWallet?.wallet_id}/kyc-info`,
							{ bvn },
							{
								baseURL: process?.env?.MONNIFY_API_ENDPOINT,
								headers: {
									Authorization: `Bearer ${resAuth?.data?.responseBody?.accessToken}`,
								},
							}
						);

						await UserModel.findByIdAndUpdate({ _id: req.user._id }, { bvn });

						res.status(200).json({
							msg: `updated successfully`,
						});
					} catch (error) {
						console.log(
							"Error verifying BVN:",
							error.response ? error.response.data : error.message
						);
						res.status(500).json({ msg: "BVN Verification Failed" });
					}
				}
			}
		}

		//await WalletHistory.findByIdAndUpdate(newWallet?._id);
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
		url: mailT,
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

		let userData = await UserModel.findOne({ email });

		// If no user in db
		if (!userData)
			return ErrorResponse(res, 404, "User does not exist", "email");

		var token;
		do {
			token = getUniquePasscode(5);

			var checkToken = await UserModel.findOne({ token });
		} while (checkToken);
		console.log({ token, email });
		try {
			let mailSend = await mailProcessUser({
				fullname: `${userData?.lastName} ${userData?.lastName}`,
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

		await UserModel.findOneAndUpdate(
			{ _id: userData._id },
			{
				token,
				isToReset: true,
			}
		);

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

		let { otp, password } = req.body;

		let otpCheck = await UserModel.findOne({
			token: otp,
		});

		if (!otpCheck) return ErrorResponse(res, 404, "Invalid otp", "otp");

		let errArr = [];

		if (!password || password.length < 6)
			errArr.push({
				msg: `${password}, Password length required of minimum length of 6...`,
				param: "password",
			});

		if (
			!/\d/.test(password) ||
			!/[`!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~]/.test(password)
		)
			errArr.push({
				msg: `${
					password ? `${password}, ` : ""
				}Password must have at least a number and a special character`,
				param: "password",
			});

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

		await UserModel.findOneAndUpdate(
			{ _id: otpCheck?._id },
			{
				password: savePassword,
				isToReset: false,
				isThirdParty: false,
				token: "",
			},
			{ new: true }
		);

		let newActivity = new ActivityModel({
			user: otpCheck?._id,
			message: `Password reset`,
			reference: otpCheck?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		await newActivity?.save();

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

		await UserModel.findOneAndUpdate(
			{ _id: req?.user?._id },
			{
				avatar: savedData[0],
			}
		);

		for (let f = 0; f < savedData.length; f++) {
			try {
				await ContentModel.findByIdAndUpdate(
					savedData[f],
					{
						reference: req?.user?._id,
						user: req?.user?._id,
					},
					{ new: true }
				);
			} catch (error) {
				console.log({ error: error.message });
				return ErrorResponse(res, 400, error.message);
			}
		}
		// console.log({ reqUser: req?.user });
		if (req?.user?.avatar)
			await ContentModel.findByIdAndDelete(req?.user?.avatar);

		let newActivity = new ActivityModel({
			user: req?.user?._id,
			message: `Update Avatar`,
			reference: req?.user?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		await newActivity?.save();

		let user = await UserModel.findById(req?.user?._id)
			.select(
				"firstName active lastName email avatar slug telephone privilege isEmailVerified lastVisited gender bio"
			)
			.populate({
				path: "avatar",
				select: "url format type",
				strictPopulate: false,
			});
		res.json({ data: user, msg: "Profile picture updated successfully" });
	} catch (error) {
		if (savedData?.length > 0) {
			await removeGeneral([avatar]);
			for (let k = 0; k < savedData?.length; k++) {
				await ContentModel.findByIdAndDelete(savedData[k]);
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

		let findUser = await UserModel.findById(req?.user?._id);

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

		await UserModel.findOneAndUpdate(
			{ _id: req?.user?._id },
			{
				bio: bio ? bio : findUser?.bio,
				firstName: firstName ? firstName : findUser?.firstName,
				lastName: lastName ? lastName : findUser?.lastName,
				date_of_birth: date_of_birth
					? moment(date_of_birth).add(moment().utcOffset() / 60, "h")
					: findUser?.date_of_birth,
				gender: gender ? gender?.toLowerCase() : findUser?.gender,
			}
		);

		let newActivity = new ActivityModel({
			user: req?.user?._id,
			message: `Update Profile details`,
			reference: req?.user?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		await newActivity?.save();

		let user = await UserModel.findById(req?.user?._id)
			.select(
				"firstName active lastName email avatar slug telephone privilege isEmailVerified lastVisited gender bio"
			)
			.populate({
				path: "avatar",
				select: "url format type",
				strictPopulate: false,
			});
		res.json({ data: user, msg: "Profile updated successfully" });
	} catch (error) {
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}` }],
		});
	}
};

export let coundownTimer = time => {
	let toDate = new Date(time).getTime(),
		now = new Date().getTime(),
		distance = toDate - now;

	let hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
	let minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));

	return `${hours}h:${minutes}m`;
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
			let saveMe = new ContentModel({
				...finalData[s],
			});

			await saveMe.save();
			savedData.push(saveMe._id);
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

		let find: any = { referee: req?.user?._id };

		if (req?.user?.isAdmin && req?.query?.allCases) delete find.referee;

		let features = new APIfeatures(
			ReferralModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query.populate(
			"user referee",
			"firstName lastName email telephone"
		);

		let totalData = await ReferralModel.find(find);

		let paginate = pagination(
			totalData?.length,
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

		let find: any = { privilege: { $nin: ["agent"] } };

		if (search) {
			find = {
				...find,
				$or: [
					{
						firstName: { $regex: search, $options: "i" },
					},
					{
						lastName: { $regex: search, $options: "i" },
					},
					{ email: { $regex: search, $options: "i" } },
					{ telephone: { $regex: search, $options: "i" } },
				],
			};
		}

		let features = new APIfeatures(
			UserModel.find(find),
			req?.query,
			"-createdAt"
		)
			.paginating()
			.sorting();

		let data = await features.query
			.select("-password -token")
			.populate("wallet");

		let totalData = await UserModel.find(find).populate("wallet");

		let paginate = pagination(
			totalData?.length,
			req?.query?.page,
			req?.query?.limit,
			data.length
		);

		let main: any = {
			data,
			paginate,
			search,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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

		let find: any = { privilege: { $nin: ["agent", "superadmin"] } };
		let walletValue = [],
			bonusValue = [],
			commissionValue = [],
			referralValue = [],
			transactionValue = [];

		let totalData = await UserModel.find(find).populate("wallet");

		for (let i = 0; i < totalData.length; i++) {
			if (totalData?.[i]?.wallet) {
				walletValue?.push(totalData?.[i]?.wallet?.available);
				bonusValue?.push(totalData?.[i]?.wallet?.bonus);
				commissionValue?.push(totalData?.[i]?.wallet?.commission);
				referralValue?.push(totalData?.[i]?.wallet?.referral);

				if (!notransact) {
					let findTrans = await TransactionModel.find({
						user: totalData?.[i]?._id,
						status: true,
					});

					let amount = findTrans?.reduce((a, i) => (a += Number(i?.amount)), 0);

					transactionValue?.push(amount);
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

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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

		let typeArr = ["purchase", "wallet"];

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

		let findThisIn = await UserModel.findById(user);

		if (!findThisIn) return ErrorResponse(res, 404, "User not found", "user");

		if (findThisIn?.privilege === "agent")
			return ErrorResponse(res, 404, "User not valid", "user");

		if (type === "purchase")
			var purchaseHistory = await TransactionModel.find({
				user,
			})
				.populate("user", "avatar lastName firstName email telephone")
				.sort("-createdAt");
		if (type === "wallet")
			var walletHistory = await WalletHistory.find({
				user,
				title: "wallet",
			})
				.populate("user", "avatar lastName firstName email telephone")
				.sort("-createdAt");

		let main: any = {
			msg: `${findThisIn?.lastName} ${type} history retrieved successfully`,
			data: type === "wallet" ? walletHistory : purchaseHistory,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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

		let findAgent = await UserModel?.find({ privilege: "agent" });

		if (findAgent?.length > 0)
			return ErrorResponse(
				res,
				400,
				"This database already has an active agent running its affairs"
			);

		let errArr = [];

		if (!validateEmail(email))
			errArr.push({ msg: "Invalid email", param: "email" });

		const checkEmail = await UserModel.findOne({ email });
		if (checkEmail) errArr.push({ msg: "Email exist", param: "email" });

		const checkTelephone = await UserModel.findOne({ telephone });
		if (checkTelephone)
			errArr.push({ msg: "Telephone number exist", param: "telephone" });

		if (errArr?.length > 0) return ErrorResponse(res, 400, null, null, errArr);

		var newUser, token;
		do {
			token = getUniquePasscode(5);

			var checkToken = await UserModel.findOne({ token });
		} while (checkToken);

		newUser = new UserModel({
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

		await newUser.save();

		try {
			var levelCheck = 1;
			do {
				var wallet_id =
					levelCheck === 1
						? telephone?.slice(telephone?.length - 10)
						: getUniquePasscode(10);

				var checkWalletId = await WalletModel.findOne({ wallet_id });
				levelCheck = levelCheck + 1;
			} while (checkWalletId);

			var newWallet = new WalletModel({
				user: newUser?._id,
				wallet_id,
			});
			await newWallet.save();
		} catch (error) {
			await WalletModel.findByIdAndDelete(newWallet?._id);
			await UserModel.findByIdAndDelete(newUser?._id);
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
				await WalletModel.findByIdAndDelete(newWallet?._id);
				await UserModel.findByIdAndDelete(newUser?._id);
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
				await WalletModel.findByIdAndDelete(newWallet?._id);
				await UserModel.findByIdAndDelete(newUser?._id);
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
		// 		await WalletModel.findByIdAndDelete(newWallet?._id);
		// 		await UserModel.findByIdAndDelete(newUser?._id);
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
				...newUser?._doc,
			});

			if (!mailSend && typeof mailSend !== "undefined")
				return ErrorResponse(res, 400, "Technical issue with mailing system");
		} catch (error) {
			await UserModel.findByIdAndDelete(newUser?._id);
			await WalletModel.findByIdAndDelete(newWallet?._id);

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
		console.log({ token, email });

		res.status(201).json({
			status: "Okay",
			msg: `If email exist, user should visit mail to verify account`,
		});
	} catch (error) {
		console.log(error.message);
		await UserModel.findByIdAndDelete(newUser?._id);
		await WalletModel.findByIdAndDelete(newWallet?._id);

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
		let userData = await UserModel.findById(req?.user?._id);
		// Know user found by email, comparing password
		let isMatch = await bcrypt.compare(oldPassword, userData.password);
		let errArr = [];
		// If error
		if (!isMatch)
			errArr.push({
				msg: "Invalid old password...",
				param: "oldPassword",
			});

		if (!newPassword || newPassword.length < 6)
			errArr.push({
				msg: `${newPassword}, Password length required of minimum length of 6...`,
				param: "newPassword",
			});

		if (
			!/\d/.test(newPassword) ||
			!/[`!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~]/.test(newPassword)
		)
			errArr.push({
				msg: `${
					newPassword ? `${newPassword}, ` : ""
				}Password must have at least a number and a special character`,
				param: "newPassword",
			});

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

		await UserModel.findOneAndUpdate(
			{ _id: req?.user?._id },
			{
				password: savePassword,
			},
			{ new: true }
		);

		let newActivity = new ActivityModel({
			user: req?.user?._id,
			message: `Update Password`,
			reference: req?.user?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: false,
		});

		await newActivity?.save();

		res.json({ msg: "Password updated successfully" });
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

		let findThisIn = await UserModel.findById(user);

		if (!findThisIn) return ErrorResponse(res, 404, "User not found", "user");

		if (findThisIn?.privilege === "agent")
			return ErrorResponse(res, 404, "User not valid", "user");

		await UserModel.findByIdAndUpdate(
			user,
			{
				status: !findThisIn?.status ? true : false,
				statusText: !findThisIn?.status ? "activated" : "suspended",
			},
			{ new: true }
		);

		let data = await UserModel.findById(user)
			.select("-password -token")
			.populate("wallet");

		let newActivity = new ActivityModel({
			user: req?.user?._id,
			message: `${!findThisIn?.status ? "activated" : "suspended"} ${
				data?.firstName
			} ${findThisIn?.lastName} account`,
			reference: data?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
		});

		await newActivity?.save();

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

		let findThisIn = await UserModel.findById(user);

		if (!findThisIn) return ErrorResponse(res, 404, "User not found", "user");

		if (findThisIn?.privilege === "agent")
			return ErrorResponse(res, 400, "User not valid", "user");

		await UserModel.findByIdAndUpdate(
			user,
			{
				privilege: type,
			},
			{ new: true }
		);

		let data = await UserModel.findById(user)
			.select("-password -token")
			.populate("wallet");

		let newActivity = new ActivityModel({
			user: req?.user?._id,
			message: `switched ${data?.firstName} ${findThisIn?.lastName} account to ${type}`,
			reference: data?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
		});

		await newActivity?.save();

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

		let find: any = { privilege: { $nin: ["agent"] } };

		if (search) {
			find = {
				...find,
				$or: [
					{
						firstName: { $regex: search, $options: "i" },
					},
					{
						lastName: { $regex: search, $options: "i" },
					},
					{ email: { $regex: search, $options: "i" } },
					{ telephone: { $regex: search, $options: "i" } },
				],
			};
		}

		let totalData = await UserModel.find(find)
			.select("-password -token")
			.populate("wallet")
			.sort("-createdAt");

		let main: any = {
			result: totalData?.length,
			data: totalData,
			search,
		};

		let success = client.set(
			`${req?.method}${req?.originalUrl}${req?.user?._id}`,
			main,
			60 * 60 * 5
		);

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

		let checkBank = await ManualAccountModel.findOne({
			bank_code,
			account_number,
		});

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
					baseURL: "https://api.paystack.co",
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

		var newBank = new ManualAccountModel({
			bank_code,
			bank_name,
			user: req?.user?._id,
			account_name: res1?.data?.data?.account_name,
			account_number: res1?.data?.data?.account_number,
		});

		await newBank?.save();

		res.json({ msg: "Account number added successfully", data: newBank });
	} catch (error) {
		if (newBank) {
			await ManualAccountModel.findByIdAndDelete(newBank?._id);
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

		let findId = await ManualAccountModel.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Bank data not found", "id");

		await ManualAccountModel?.findByIdAndDelete(id, { new: true });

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

		let data = await ManualAccountModel?.find();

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

		let findUser = await UserModel.findById(user);
		if (!findUser) return ErrorResponse(res, 400, "User not found", "user");

		let message = type;

		if (type?.toLowerCase() === "login") {
			await LoginModel.deleteMany({ user });
			message = "Login deactivation";
		}

		if (type?.toLowerCase() === "wallet") {
			await WalletModel.findOneAndUpdate({ user }, { wallet_pin: "" });
			message = "Wallet pin deactivation";
		}

		if (type?.toLowerCase() === "password") {
			var getP = getUniquePasscode(),
				password = `@Pass${getP}`;

			// Create salt && hash
			// Encrypt password
			let salt = await bcrypt.genSalt(12);
			// Save password
			var savePassword = await bcrypt.hash(password, salt);
			// Save data in database
			console.log({ email: findUser?.email, password });

			try {
				let mailSend = await mailProcessUser({
					...findUser?._doc,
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
			await UserModel.findByIdAndUpdate(user, { password: savePassword });
			message = `New Password sent to ${findUser?.email}, password`;
		}

		if (type?.toLowerCase() === "details") {
			let msg1 = "",
				msg2 = "";
			if (telephone) {
				let errArr = [];
				const checkTelephone = await UserModel.findOne({ telephone });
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

				await UserModel.findByIdAndUpdate(user, { telephone });
				msg1 = "Telephone, ";
			}
			if (email) {
				if (!validateEmail(email))
					return ErrorResponse(res, 400, "Invalid email", "email");
				const checkEmail = await UserModel.findOne({
					email: email?.toLowerCase(),
				});
				if (checkEmail && checkEmail?._id?.toString() !== user?.toString())
					return ErrorResponse(res, 400, "Email exist", "email");

				await UserModel.findByIdAndUpdate(user, {
					email: email?.toLowerCase(),
				});

				msg2 = "Email, ";
			}

			message = `${msg1} ${msg2} details`;
		}

		let newActivity = new ActivityModel({
			user: req?.user?._id,
			message: `reset ${message} for ${findUser?.lastName} ${findUser?.firstName}`,
			domain: req?.userDomain,
			reference: findUser?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
		});

		await newActivity?.save();

		let data = await UserModel.findById(user)
			.select("-password -token")
			.populate("wallet");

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

		let findUser = await UserModel.findById(user);
		if (!findUser) return ErrorResponse(res, 400, "User not found", "user");

		if (findUser?.isAdmin)
			if (
				findUser?.privilege === "superadmin" ||
				findUser?.privilege === "agent"
			)
				return ErrorResponse(
					res,
					400,
					"Admins' cannot be deleted, please contact the developer",
					"user"
				);

		let newWallet = await WalletModel.findOne({ user });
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

		await WalletModel.findByIdAndDelete(newWallet?._id);

		await UserModel.findByIdAndDelete(user);

		let newActivity = new ActivityModel({
			user: req?.user?._id,
			message: `deleted ${findUser?.privilege} ${findUser?.lastName} ${findUser?.firstName} account`,
			domain: req?.userDomain,
			reference: findUser?._id,
			IdPath: "User",
			deviceProperties: req?.deviceInfo,
			isAdmin: true,
			data: findUser,
		});

		await newActivity?.save();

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

		let userData = await UserModel.findOne({ email: email?.toLowerCase() });

		// If no user in db
		if (!userData)
			return ErrorResponse(res, 404, "User does not exist", "email");

		if (userData?.isEmailVerified)
			return ErrorResponse(res, 400, "User Email already verified", "email");

		var token;
		do {
			token = getUniquePasscode(5);

			var checkToken = await UserModel.findOne({ token });
		} while (checkToken);
		console.log({ token });
		try {
			let mailSend = await mailProcessUser({
				fullname: `${userData?.lastName} ${userData?.lastName}`,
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

		await UserModel.findOneAndUpdate(
			{ _id: userData._id },
			{
				token,
			}
		);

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

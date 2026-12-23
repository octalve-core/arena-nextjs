import { limitCodeRequests } from "../../middleware/code-request-limit";
import { Router } from "../../http/router";
import { PASSWORD_RULE, passwordProblem } from "../../../shared/password";
import { check, param, query } from "express-validator";
import {
	addBankManual,
	confirmEmail2,
	deleteBankManual,
	deleteUser,
	getAllUsers,
	getBankManual,
	getReferrals,
	getUserDetails,
	getUsers,
	getUsersWalletPurchase,
	getUserTotalAmount,
	LoginUser,
	RegisterAgent,
	RegisterUser,
	resendOtp,
	resetActivities,
	resetPasswordUser,
	suspendRestoreUser,
	switchUserAgentUser,
	updatePassword,
	updateUserLogo,
	updateUserProfile,
	validateResetOtp,
	updateBvn,
} from "./user.controller";
import {
	DevAuth,
	UserAgentAuth,
	UserAuth,
	UserAuthNonNecessary,
	UserLoginTimer,
} from "../../middleware/auth";

const router = new Router();

router
	.route("/register")
	.post(
		UserAuthNonNecessary,
		[
			check("email", "Email is required").isEmail(),
			// check("telephone", "Telephone is required").isMobilePhone("any"),
			check("lastName", "Lastname required").notEmpty(),
			check("firstName", "Firstname required").notEmpty(),
			check("password").custom(value => {
				if (passwordProblem(value)) throw new Error(PASSWORD_RULE);
				return true;
			}),
		],
		RegisterUser
	)
	.get(UserAuth, getUserDetails)
	.put(UserAuth, updateUserProfile);

router.put(
	"/update-avatar",
	UserAuth,
	[
		check("avatar.url", "Valid Image url is required").isURL(),
		check("avatar.id", "Image ID required").notEmpty(),
	],
	updateUserLogo
);

router.put(
	"/update-password",
	UserAuth,
	[
		check("oldPassword", "Old password required").notEmpty(),
		check("newPassword", "New password required").notEmpty(),
	],
	updatePassword
);

router
	.route("/reset-password")
	.put(
		limitCodeRequests,
		UserLoginTimer,
		[check("email", "Email required").isString().bail().isEmail()],
		resetPasswordUser
	)
	.post(
		[
			check("email", "Email required").isString().bail().isEmail(),
			check("otp", "Otp token required").isString().bail().notEmpty(),
			check("password").custom(value => {
				if (passwordProblem(value)) throw new Error(PASSWORD_RULE);
				return true;
			}),
		],
		validateResetOtp
	);

router.route("/login").post(
	UserAuthNonNecessary,
	[
		check("email", "Email/Telephone detail is required")
			.isString()
			.bail()
			.notEmpty(),
		check("password", "Password length required of minimum length of 6")
			.isString()
			.bail()
			.isLength({
				min: 6,
			}),
	],
	LoginUser
);

// The handler checks the BVN itself and answers in this endpoint's own `{ msg }` shape. (The validators that
// were listed here never ran: the handler did not read their result, and one asked for a `:user` parameter
// this route does not have.)
router.put("/updateBvn", UserAuth, updateBvn);

router.post(
	"/otp",
	[check("otp", "Otp required").isString().bail().notEmpty()],
	confirmEmail2
);

router
	.route("/resend-otp")
	.patch(
		limitCodeRequests,
		[check("email", "Email required").isString().bail().isEmail()],
		resendOtp
	);

router.post(
	"/register-agent",
	DevAuth,
	[
		check("email", "Email is required").isEmail(),
		check("telephone", "Telephone is required").isMobilePhone("any"),
		check("lastName", "Lastname required").notEmpty(),
		check("firstName", "Firstname required").notEmpty(),
	],
	RegisterAgent
);

router.route("/manage-users").get(UserAuth, UserAgentAuth, getUsers);

router
	.route("/manage-manual-bank")
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("bank_code", "Account bank name/code is required").isNumeric(),
			check("bank_name", "Account bank name/code is required").notEmpty(),
			check("account_number", "Account number is required").isNumeric(),
		],
		addBankManual
	)
	.delete(
		UserAuth,
		UserAgentAuth,
		[query("id", "Valid id is required").isMongoId()],
		deleteBankManual
	)
	.get(UserAuth, getBankManual);

router
	.route("/manage-users/all-users")
	.get(UserAuth, UserAgentAuth, getAllUsers)
	.put(UserAuth, UserAgentAuth, getUserTotalAmount);

router
	.route("/manage-users/:user")
	.get(
		UserAuth,
		UserAgentAuth,
		[
			query("type", "Action type is required").notEmpty(),
			param("user", "Valid user id is required").isMongoId(),
		],

		getUsersWalletPurchase
	)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			query("type", "Action type is required").notEmpty(),
			param("user", "Valid user id is required").isMongoId(),
		],
		suspendRestoreUser
	)
	.put(
		UserAuth,
		UserAgentAuth,
		[
			query("type", "Privilege type is required").notEmpty(),
			param("user", "Valid user id is required").isMongoId(),
		],
		switchUserAgentUser
	)
	.patch(
		UserAuth,
		UserAgentAuth,
		[
			query("type", "Privilege type is required").notEmpty(),
			param("user", "Valid user id is required").isMongoId(),
		],
		resetActivities
	)
	.delete(
		UserAuth,
		UserAgentAuth,
		[param("user", "Valid user id is required").isMongoId()],
		deleteUser
	);

router.route("/manage-referral").get(UserAuth, getReferrals);

export default router;

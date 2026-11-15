import { Router } from "../../http/router";
import { check, query } from "express-validator";
import {
	addWallet,
	debitWallet,
	deleteCardSaved,
	fundWallet,
	fundWalletFlutterwave,
	generateVirtualAccount,
	generateVirtualAccountCebiz,
	generateWalletAccount,
	getCardSaved,
	getProviderBalance,
	getManualApproval,
	getWalletBalance,
	getWalletBonusHistory,
	getWalletHistory,
	getWalletManualHistory,
	getWalletProviderStat,
	getWalletUser,
	giveBonus,
	moveBonus,
	moveCommission,
	moveReferral,
	transferFund,
	updateManualApproval,
	WebhookFlutterwave,
	WebhookLinkCebiz,
	WebhookLinkPaystack,
	WebhookMonnify,
	setWalletPin,
	generateTransactionReference,
	fundWalletMonnify,
	getWalletFundingHistory,
	getWalletStat,
} from "./wallet.controller";
import { UserActive, UserAgentAuth, UserAuth } from "../../middleware/auth";

let router = new Router();

router
	.route("/")
	.get(
		UserAuth,
		[query("type", "Wallet type is required").notEmpty()],
		getWalletHistory
	);

router
	.route("/manage-wallet-provider")
	.get(UserAuth, UserAgentAuth, getWalletProviderStat)
	.post(
		UserAuth,
		UserAgentAuth,
		[query("provider", "Provider type required").notEmpty()],

		getWalletFundingHistory
	);

router
	.route("/manage-paystack")
	.post(
		UserAuth,
		UserActive,
		[check("reference", "Payment reference required").notEmpty()],
		fundWallet
	);

router
	.route("/manage-monnify")
	.post(
		UserAuth,
		UserActive,
		[check("transactionReference", "Payment reference required").notEmpty()],
		fundWalletMonnify
	);

router
	.route("/manage-flutterwave")
	.post(
		UserAuth,
		UserActive,
		[
			check("flw_ref", "Payment reference required").notEmpty(),
			check("transaction_id", "Payment transaction id required").notEmpty(),
			check("amount", "Amount required").isNumeric(),
		],
		fundWalletFlutterwave
	);

router
	.route("/manual-funding")
	.get(UserAuth, UserAgentAuth, getWalletManualHistory);

router.route("/manage-pending-history").get(
	UserAuth,
	UserAgentAuth,
	[query("type", "Pending history type is required").notEmpty()],

	getManualApproval
);

router
	.route("/manage-pending-history/:id")
	.put(UserAuth, UserAgentAuth, updateManualApproval);

router
	.route("/manage-bonus")
	.post(
		UserAuth,
		UserAgentAuth,
		[check("amount", "Amount required").isNumeric()],

		giveBonus
	)
	.put(UserAuth, UserActive, moveBonus)
	.get(UserAuth, UserAgentAuth, getWalletBonusHistory);

router.route("/manage-commission").put(UserAuth, UserActive, moveCommission);

router.route("/manage-referral").put(UserAuth, UserActive, moveReferral);

router.route("/manage-wallet-balance").get(UserAuth, getWalletBalance);

router.route("/manage-wallet-stat").get(UserAuth, getWalletStat);

router
	.route("/manage-wallet-debit-user")
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("amount", "Amount is required").isNumeric(),
			check("type", "Type is required").notEmpty(),
			check("user", "User is required").notEmpty(),
		],
		debitWallet
	);

router
	.route("/manage-wallet-pin")
	.post(UserAuth, [check("pin", "Pin is required").isNumeric()], setWalletPin)
	.put(
		UserAuth,
		[
			check("pin", "Pin is required").isNumeric(),
			check("oldPin", "Old Pin is required").isNumeric(),
		],
		setWalletPin
	);

router
	.route("/manage-wallet")
	.get(UserAuth, getWalletUser)
	.put(
		UserAuth,
		UserActive,
		[
			check("amount", "Amount is required").isNumeric(),
			check("type", "Type is required").notEmpty(),
			check("user", "User is required").notEmpty(),
		],
		transferFund
	)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("amount", "Amount is required").isNumeric(),
			check("type", "Type is required").notEmpty(),
			check("user", "User is required").notEmpty(),
		],
		addWallet
	)
	.patch(
		UserAuth,
		UserAgentAuth,
		[check("email", "Email is required").isEmail()],
		generateWalletAccount
	);

router
	.route("/manage-card")
	.get(UserAuth, getCardSaved)
	.delete(
		UserAuth,
		UserActive,
		[query("cardId", "Valid card _id is required").isMongoId()],
		deleteCardSaved
	);

router
	.route("/generate-virtual-account")
	.post(UserAuth, UserActive, generateVirtualAccount);

router
	.route("/generate-virtual-account-cebiz")
	.post(UserAuth, UserActive, generateVirtualAccountCebiz);

router.route("/manage-webhook").post(WebhookLinkPaystack);

router.route("/manage-webhook-monnify").post(WebhookMonnify);

router.route("/manage-webhook-flutterwave").post(WebhookFlutterwave);

router.route("/manage-webhook-cebiz").post(WebhookLinkCebiz);

router
	.route("/get-provider-balance")
	.get(UserAuth, UserAgentAuth, getProviderBalance);

router
	.route("/generate-wallet-reference")
	.get(UserAuth, generateTransactionReference);

export default router;

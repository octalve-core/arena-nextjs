import type { ApiRequest, ApiResponse } from "../../http/types";
import { Router } from "../../http/router";
import { body, query, check } from "express-validator";
import {
	addUserTransaction,
	deleteMultipleTransaction,
	deleteTransaction,
	failedMultipleTransaction,
	failTransaction,
	findTransactionsStat,
	getDataTransactions,
	getDataTransactionsStat,
	getTransactions,
	getTransactionsStat,
	manageTransactionWebhook,
	successMultipleTransaction,
	successTransaction,
} from "./transactions.controller";
import { UserActive, UserAgentAuth, UserAuth } from "../../middleware/auth";
// import TransactionModel from "../../models/transaction.model";

let router = new Router();

// router.patch(async (req: ApiRequest, res: ApiResponse) => {
// 	try {
// 		await TransactionModel.updateMany(
// 			{},
// 			{ provider: "honourworld" },
// 			{ new: true }
// 		);
// 		res.json({ msg: "Done" });
// 	} catch (error) {
// 		console.log(error);
// 		return res.status(500).json({
// 			msg: error,
// 		});
// 	}
// });

router
	.route("/")
	.get(
		UserAuth,
		[query("type", "Transaction type is required").notEmpty()],
		getTransactions
	)
	.put(
		UserAuth,
		UserActive,
		[body("id", "Transaction id(s) is required").isArray()],
		deleteMultipleTransaction
	)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("user", "User id(s) is required").isMongoId(),
			check("category", "Transaction category is required").notEmpty(),
		],
		addUserTransaction
	);

router
	.route("/mark-delete")
	.put(
		UserAuth,
		UserAgentAuth,
		[body("id", "Transaction id(s) is required").isArray()],
		deleteMultipleTransaction
	);

router
	.route("/mark-success")
	.put(
		UserAuth,
		UserAgentAuth,
		[body("id", "Transaction id(s) is required").isArray()],
		successMultipleTransaction
	);

router
	.route("/mark-fail")
	.put(
		UserAuth,
		UserAgentAuth,
		[body("id", "Transaction id(s) is required").isArray()],
		failedMultipleTransaction
	);

router
	.route("/data")
	.get(UserAuth, UserAgentAuth, getDataTransactions)
	.patch(UserAuth, UserAgentAuth, getDataTransactionsStat);

router
	.route("/manage-transactions")
	.get(UserAuth, UserAgentAuth, getTransactionsStat)
	.post(UserAuth, UserAgentAuth, findTransactionsStat);

router.route("/:id").put(UserAuth, deleteTransaction);

router.route("/manage-transaction-webhook").post(manageTransactionWebhook);

router
	.route("/:id/mark-delete")
	.put(UserAuth, UserAgentAuth, deleteTransaction);

router
	.route("/:id/mark-success")
	.put(UserAuth, UserAgentAuth, successTransaction);

router.route("/:id/mark-fail").put(UserAuth, UserAgentAuth, failTransaction);

export default router;

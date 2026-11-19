import type { ApiRequest, ApiResponse } from "../../http/types";
import { isValidObjectId } from "../../middleware/auth";
import { ErrorResponse } from "../../lib/api-helpers";
import { faqRepository } from "../../repositories/faq.repository";
import { Router } from "../../http/router";
import { check, query, validationResult } from "express-validator";
import { UserAgentAuth, UserAuth } from "../../middleware/auth";

let router = new Router();

export const addFaqs = async (req: ApiRequest, res: ApiResponse) => {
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
		let { details, summary } = req?.body;

		var newFaq = faqRepository.build({
			summary,
			details,
		});

		await faqRepository.save(newFaq);

		res.json({ msg: "Faq added successfully", data: newFaq });
	} catch (error) {
		if (newFaq) {
			await faqRepository.remove(newFaq?._id);
		}
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const deleteFaqs = async (req: ApiRequest, res: ApiResponse) => {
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

		let findId = await faqRepository.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Faq data not found", "id");

		await faqRepository.remove(id);

		res.json({
			msg: `${findId?.summary} deleted successfully`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const getFaqs = async (req: ApiRequest, res: ApiResponse) => {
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

		let data = await faqRepository.list();

		res.json({ msg: `Faq deleted successfully`, data });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

export const updateFaqs = async (req: ApiRequest, res: ApiResponse) => {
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
		let { summary, details } = req?.body,
			{ id } = req?.query;

		let checkId = isValidObjectId(id);

		if (!checkId) return ErrorResponse(res, 400, "Invalid update id", "id");

		let findId = await faqRepository.findById(id);

		if (!findId) return ErrorResponse(res, 404, "Updated data not found", "id");

		await faqRepository.update(id, {
			summary: summary ? summary : findId?.summary,
			details: details ? details : findId?.details,
		});

		let newUpdate = await faqRepository.findById(id);

		res.json({ msg: "Faq updated successfully", data: newUpdate });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

router
	.route("/")
	.get(getFaqs)
	.post(
		UserAuth,
		UserAgentAuth,
		[
			check("details", "Details required").notEmpty(),
			check("summary", "Summary is required").notEmpty(),
		],
		addFaqs
	)
	.put(
		UserAuth,
		UserAgentAuth,
		[
			query("id", "Valid id is required").isMongoId(),
			check("details", "Details required").notEmpty(),
			check("summary", "Summary is required").notEmpty(),
		],
		updateFaqs
	)
	.delete(
		UserAuth,
		UserAgentAuth,
		[query("id", "Valid id is required").isMongoId()],
		deleteFaqs
	);

export default router;

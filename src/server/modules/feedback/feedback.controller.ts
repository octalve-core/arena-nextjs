import type { ApiRequest, ApiResponse } from "../../http/types";
import { validationResult } from "express-validator";
import { contactRepository } from "../../repositories/contact.repository";
import { ErrorResponse, pagination } from "../../lib/api-helpers";
import { EmailGmail } from "../../lib/mailer";

// @route POST /cedo/feedback
// @desc Send message
// @access Public
export const createMessage = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let errors = validationResult(req);
		if (!errors.isEmpty())
			return res.status(400).json({
				error: errors.array(),
			});

		let { fullname, email, message } = req.body;

		let details: any = {
			type: "feedback",
			email: process.env.MAIL_USER,
			// email: "bimatech4ever@gmail.com",
			subject: `Mail from ${fullname} through ${process.env.AGENT_ACCOUNT_NAME} website`,
			message,
			fullname,
			Cemail: email,
		};

		try {
			let mailSend = await EmailGmail(details);

			if (!mailSend && typeof mailSend !== "undefined")
				return res.status(400).json({
					error: [
						{
							msg: `Technical issue with mailing system`,
							param: "mail",
						},
					],
				});
		} catch (error) {
			console.log({
				errorBody: error?.response?.body?.errors,
			});
			if (error) return ErrorResponse(res, 400, error.message);
		}

		await contactRepository.create({ fullname, email, message });

		res.json({
			msg: `Thank you for contacting us, we'll get back to you soon!!!`,
		});
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

// @route GET /cedo/feedback
// @desc Get All Messages
// @access Private Admin
export const getAllMessages = async (req: ApiRequest, res: ApiResponse) => {
	try {
		let { data: messages, total } = await contactRepository.page(req.query);

		let paginate = pagination(
			total,
			req?.query?.page,
			req?.query?.limit,
			messages?.length
		);

		res.json({ data: messages, paginate });
	} catch (error) {
		console.log(error.message);
		return res.status(500).json({
			error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
		});
	}
};

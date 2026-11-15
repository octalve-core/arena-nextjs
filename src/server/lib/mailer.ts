import fs from "fs";
import path from "path";
import Handlebars from "handlebars";
import nodemailer from "nodemailer";
import { devToolsEnabled } from "../../shared/dev-tools";
import { recordDevEmail } from "./dev-inbox";
import { htmlToText } from "./html-text";

// Templates live in src/server/views/mail (traced into the build via next.config.ts)
const viewsDir = path.join(process.cwd(), "src/server/views/mail");

export type MailTransport = "gmail" | "inbox";

/**
 * Where mail goes. `MAIL_TRANSPORT` always wins (`gmail` | `inbox`); unset: Gmail when its credentials are
 * configured, else the in-app dev inbox WHEN the dev tools are on, else Gmail (the legacy behaviour: the send
 * fails loudly instead of silently dropping mail). Choosing `inbox` where the dev tools are off is an error,
 * never a quiet "mail goes nowhere" in production. (ADR 0011)
 */
export function mailTransport(
	env: Record<string, string | undefined> = process.env
): MailTransport {
	const chosen = env.MAIL_TRANSPORT?.trim().toLowerCase();
	if (chosen === "inbox") {
		if (!devToolsEnabled(env))
			throw new Error(
				"MAIL_TRANSPORT=inbox needs the dev tools on (APP_ENV=development, or staging with DEV_TOOLS=true and DEV_TOOLS_TOKEN). It is never available in production."
			);
		return "inbox";
	}
	if (chosen === "gmail") return "gmail";
	if (chosen)
		throw new Error(
			`Unknown MAIL_TRANSPORT "${chosen}". Use "gmail" or "inbox".`
		);
	if (env.MAIL_USER && env.MAIL_PASS) return "gmail";
	return devToolsEnabled(env) ? "inbox" : "gmail";
}

/** The name shown in mail. Was a hard-coded "HonourWorld" (a previous brand) when nothing was configured. */
export const brandName = (
	env: Record<string, string | undefined> = process.env
): string =>
	env.AGENT_ACCOUNT_NAME?.trim() ||
	env.NEXT_PUBLIC_AGENT_NAME?.trim() ||
	"Data Arena";

const templateFor = (type?: string) =>
	type === "login"
		? "maillogin.hbs"
		: type === "login_user"
			? "mailloginuser.hbs"
			: type === "notification"
				? "notification.hbs"
				: type === "admin"
					? "mailverifyadmin.hbs"
					: type === "reset"
						? "resetpassword.hbs"
						: type === "feedback"
							? "feedback.hbs"
							: "mailverify.hbs";

export let EmailGmail = async (details: any): Promise<any> => {
	const transport = mailTransport();
	const source = fs.readFileSync(
		path.join(viewsDir, templateFor(details.type)),
		"utf8"
	);
	const template = Handlebars.compile(source);

	const htmlToSend = template({
		url: details?.url,
		image: process.env.IMAGE_URL
			? process.env.IMAGE_URL
			: details?.image
				? details?.image
				: `${process.env.BACKEND_ENDPOINT}/Images/logo.png`,
		name: details?.name,
		token: details?.token,
		email: details?.email,
		Cemail: details?.Cemail,
		fullname: details?.fullname,
		privilege: details?.privilege,
		title: details?.title,
		message: details?.message,
		password: details.password,
		account: brandName(),
	});

	const recipients: string[] = ([] as string[]).concat(details.email ?? []);

	if (transport === "inbox") {
		// One line, recipient and subject only: a PIN or reset link must not land in a log.
		console.log(
			`[mail:inbox] to=${recipients.join(",")} subject="${details.subject}"`
		);
		// One entry per recipient: every address has its own, complete mailbox in the inbox.
		const text = htmlToText(htmlToSend);
		for (const to of recipients)
			recordDevEmail({ to, subject: details.subject ?? "", text });
		return;
	}

	const transporter = nodemailer.createTransport({
		service: "gmail",
		auth: {
			user: process.env.MAIL_USER,
			pass: process.env.MAIL_PASS,
		},
	});

	// send mail with defined transport object
	await transporter.sendMail({
		from: `${brandName()}: ${process.env.MAIL_USER}`, // sender address
		to: recipients, // list of receivers
		subject: details.subject, // Subject line
		html: htmlToSend, // html body
	});
};

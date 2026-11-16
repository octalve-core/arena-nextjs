import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
	clearDevEmails,
	getDevEmails,
	listMailboxes,
	MAX_DEV_EMAILS,
	MAX_DEV_EMAIL_TEXT,
	recordDevEmail,
} from "@/server/lib/dev-inbox";
import { htmlToText } from "@/server/lib/html-text";
import { brandName, EmailGmail, mailTransport } from "@/server/lib/mailer";

afterEach(() => {
	clearDevEmails();
	vi.unstubAllEnvs();
});

describe("dev inbox store", () => {
	it("keeps the newest first and caps the buffer at 50", () => {
		for (let i = 0; i < MAX_DEV_EMAILS + 7; i++)
			recordDevEmail({ to: "a@x.test", subject: `s${i}`, text: "t" });
		const all = getDevEmails();
		expect(all).toHaveLength(MAX_DEV_EMAILS);
		expect(all[0].subject).toBe(`s${MAX_DEV_EMAILS + 6}`);
		expect(all.at(-1)?.subject).toBe("s7");
	});

	it("truncates a runaway body", () => {
		const email = recordDevEmail({
			to: "a@x.test",
			subject: "big",
			text: "x".repeat(MAX_DEV_EMAIL_TEXT + 500),
		});
		expect(email.text.length).toBeLessThan(MAX_DEV_EMAIL_TEXT + 50);
		expect(email.text.endsWith("[truncated]")).toBe(true);
	});

	it("hands out a copy, so callers cannot mutate the store", () => {
		recordDevEmail({ to: "a@x.test", subject: "one", text: "t" });
		getDevEmails().length = 0;
		expect(getDevEmails()).toHaveLength(1);
	});

	it("survives a module reload (it lives on globalThis)", async () => {
		recordDevEmail({ to: "a@x.test", subject: "kept", text: "t" });
		vi.resetModules();
		const fresh = await import("@/server/lib/dev-inbox");
		expect(fresh.getDevEmails().map(e => e.subject)).toEqual(["kept"]);
	});
});

describe("mailboxes (filter by address)", () => {
	it("filters by address, ignoring case and surrounding spaces", () => {
		recordDevEmail({ to: "Ada@X.test", subject: "1", text: "t" });
		recordDevEmail({ to: "bob@x.test", subject: "2", text: "t" });
		recordDevEmail({ to: "ada@x.test", subject: "3", text: "t" });
		expect(getDevEmails("ADA@x.test ").map(e => e.subject)).toEqual(["3", "1"]);
		expect(getDevEmails("nobody@x.test")).toEqual([]);
		expect(getDevEmails("")).toHaveLength(3);
		expect(getDevEmails(undefined)).toHaveLength(3);
	});

	it("does not match a substring or a lookalike address", () => {
		recordDevEmail({ to: "ada@x.test", subject: "1", text: "t" });
		expect(getDevEmails("ada@x.tes")).toEqual([]);
		expect(getDevEmails("a@x.test")).toEqual([]);
		expect(getDevEmails("xada@x.test")).toEqual([]);
	});

	it("lists every address once with its count, most recently written-to first", () => {
		recordDevEmail({ to: "ada@x.test", subject: "1", text: "t" });
		recordDevEmail({ to: "bob@x.test", subject: "2", text: "t" });
		recordDevEmail({ to: "ADA@x.test", subject: "3", text: "t" });
		expect(listMailboxes()).toEqual([
			{ address: "ADA@x.test", count: 2 },
			{ address: "bob@x.test", count: 1 },
		]);
	});
});

describe("htmlToText", () => {
	it("drops head/style/script and tags, keeps text and keeps links readable", () => {
		const text = htmlToText(
			`<html><head><style>p{}</style></head><body><script>x()</script>
			<h1>Hi &amp; welcome</h1><p>Open <a href="https://x.test/a?b=1&amp;c=2">this link</a></p>
			<h1>123456</h1></body></html>`
		);
		expect(text).toContain("Hi & welcome");
		expect(text).toContain("this link (https://x.test/a?b=1&c=2)");
		expect(text).toMatch(/^123456$/m);
		expect(text).not.toMatch(/<|p\{\}|x\(\)/);
	});
});

describe("mailTransport", () => {
	it("uses Gmail when its credentials exist", () => {
		expect(
			mailTransport({
				MAIL_USER: "u",
				MAIL_PASS: "p",
				APP_ENV: "development",
			})
		).toBe("gmail");
	});

	it("falls back to the inbox only where the dev tools are on", () => {
		expect(mailTransport({ APP_ENV: "development" })).toBe("inbox");
		expect(mailTransport({ NODE_ENV: "production" })).toBe("gmail");
		expect(mailTransport({ APP_ENV: "staging" })).toBe("gmail");
		expect(
			mailTransport({
				APP_ENV: "staging",
				DEV_TOOLS: "true",
				DEV_TOOLS_TOKEN: "t",
			})
		).toBe("inbox");
	});

	it("MAIL_TRANSPORT wins, and `inbox` in production is a loud error", () => {
		expect(
			mailTransport({
				MAIL_TRANSPORT: "inbox",
				APP_ENV: "development",
				MAIL_USER: "u",
				MAIL_PASS: "p",
			})
		).toBe("inbox");
		expect(
			mailTransport({ MAIL_TRANSPORT: "gmail", APP_ENV: "development" })
		).toBe("gmail");
		expect(() =>
			mailTransport({ MAIL_TRANSPORT: "inbox", NODE_ENV: "production" })
		).toThrow(/never available in production/);
		expect(() => mailTransport({ MAIL_TRANSPORT: "smtp" })).toThrow(
			/Unknown MAIL_TRANSPORT/
		);
	});
});

describe("EmailGmail through the inbox transport", () => {
	beforeAll(() => {
		// resolve the template folder from the repo root, as the server does
		expect(process.cwd()).toMatch(/arena-nextjs$/);
	});

	it("renders the template and records plain text instead of sending", async () => {
		vi.stubEnv("APP_ENV", "development");
		vi.stubEnv("MAIL_USER", "");
		vi.stubEnv("MAIL_PASS", "");
		vi.stubEnv("MAIL_TRANSPORT", "");
		await EmailGmail({
			type: "reset",
			email: "ada@example.test",
			subject: "Reset your password",
			fullname: "Ada Obi",
			token: "482913",
		});
		const [mail] = getDevEmails();
		expect(mail.to).toBe("ada@example.test");
		expect(mail.subject).toBe("Reset your password");
		expect(mail.text).toMatch(/^482913$/m);
		expect(mail.text).toContain("Ada Obi");
		expect(mail.text).not.toContain("<h1");
	});

	it("records one entry per recipient, so every address has a complete mailbox", async () => {
		vi.stubEnv("APP_ENV", "development");
		vi.stubEnv("MAIL_USER", "");
		vi.stubEnv("MAIL_PASS", "");
		vi.stubEnv("MAIL_TRANSPORT", "");
		await EmailGmail({
			type: "admin",
			email: ["a@x.test", "b@x.test"],
			subject: "New user",
			fullname: "N",
		});
		expect(
			getDevEmails()
				.map(e => e.to)
				.sort()
		).toEqual(["a@x.test", "b@x.test"]);
		expect(getDevEmails("b@x.test")).toHaveLength(1);
	});
});

describe("mail wording", () => {
	const templates = [
		"login",
		"login_user",
		"notification",
		"admin",
		"reset",
		"feedback",
		undefined,
	];

	it("every template renders a name, the configured brand, and no legacy brand or stray punctuation", async () => {
		vi.stubEnv("APP_ENV", "development");
		vi.stubEnv("MAIL_USER", "");
		vi.stubEnv("MAIL_PASS", "");
		vi.stubEnv("MAIL_TRANSPORT", "");
		vi.stubEnv("AGENT_ACCOUNT_NAME", "");
		vi.stubEnv("NEXT_PUBLIC_AGENT_NAME", "DataArena");
		for (const type of templates)
			await EmailGmail({
				type,
				email: "ada@x.test",
				subject: `s-${type}`,
				fullname: "Ada Obi",
				token: "12345",
				password: "pw",
				message: "m",
				privilege: "agent",
			});
		const mails = getDevEmails();
		expect(mails).toHaveLength(templates.length);
		for (const mail of mails) {
			expect(mail.text, mail.subject).not.toMatch(/HonourWorld/);
			expect(mail.text, mail.subject).toContain("DataArena");
			expect(mail.text, mail.subject).not.toMatch(
				/Hey!,|Hi ,|Here is your|,you/
			);
			if (!/s-(login|login_user|feedback)$/.test(mail.subject))
				expect(mail.text, mail.subject).toContain("Ada Obi");
		}
	});

	it("brandName prefers the mail brand, then the site brand, then a neutral default", () => {
		expect(
			brandName({ AGENT_ACCOUNT_NAME: "A", NEXT_PUBLIC_AGENT_NAME: "B" })
		).toBe("A");
		expect(brandName({ NEXT_PUBLIC_AGENT_NAME: "B" })).toBe("B");
		expect(brandName({})).toBe("Data Arena");
	});
});

describe("mail with no recipient", () => {
	it("goes to a clearly named mailbox instead of an empty one", async () => {
		vi.stubEnv("APP_ENV", "development");
		vi.stubEnv("MAIL_USER", "");
		vi.stubEnv("MAIL_PASS", "");
		vi.stubEnv("MAIL_TRANSPORT", "");
		await EmailGmail({
			type: "feedback",
			email: "",
			subject: "Hello",
			fullname: "A",
			message: "m",
		});
		expect(getDevEmails()[0].to).toBe("(no recipient configured)");
		expect(listMailboxes()[0].address).toBe("(no recipient configured)");
	});
});

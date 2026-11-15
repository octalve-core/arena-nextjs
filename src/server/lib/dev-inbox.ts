// The dev inbox store: the last 50 messages the `inbox` mail transport "sent", newest first. A ring buffer in
// PROCESS MEMORY bound to `globalThis`, so Next's hot reload (which re-evaluates modules) does not empty it.
// Per process: right for one long-lived server (a laptop, a single-instance staging), NOT shared across
// serverless instances.

export interface DevEmail {
	id: string;
	to: string;
	subject: string;
	/** Plain text. The inbox never renders mail as HTML (a message can carry anything). */
	text: string;
	sentAt: string;
}

export const MAX_DEV_EMAILS = 50;
/** A body is capped so a runaway loop cannot turn the buffer into a memory leak. */
export const MAX_DEV_EMAIL_TEXT = 20_000;

const holder = globalThis as unknown as { __arenaDevInbox?: DevEmail[] };
const store = (): DevEmail[] => (holder.__arenaDevInbox ??= []);

export function recordDevEmail(message: {
	to: string;
	subject: string;
	text: string;
}): DevEmail {
	const list = store();
	const email: DevEmail = {
		id: crypto.randomUUID(),
		to: message.to,
		subject: message.subject,
		text:
			message.text.length > MAX_DEV_EMAIL_TEXT
				? `${message.text.slice(0, MAX_DEV_EMAIL_TEXT)}\n…[truncated]`
				: message.text,
		sentAt: new Date().toISOString(),
	};
	list.unshift(email);
	list.length = Math.min(list.length, MAX_DEV_EMAILS);
	return email;
}

/** One mailbox per address: addresses are compared case-insensitively and ignoring surrounding spaces. */
export const mailboxOf = (address: string): string =>
	address.trim().toLowerCase();

/**
 * Newest first. A copy: callers cannot mutate the store. With `to`, only that address's mailbox (a mail sent
 * to several people is recorded once per recipient, so each mailbox is complete on its own).
 */
export const getDevEmails = (to?: string): DevEmail[] => {
	const all = [...store()];
	if (!to?.trim()) return all;
	const wanted = mailboxOf(to);
	return all.filter(email => mailboxOf(email.to) === wanted);
};

export interface DevMailbox {
	address: string;
	count: number;
}

/** Every address that has mail, most recently written-to first, with how many messages each holds. */
export function listMailboxes(): DevMailbox[] {
	const boxes = new Map<string, DevMailbox>();
	for (const email of store()) {
		const key = mailboxOf(email.to);
		const box = boxes.get(key);
		if (box) box.count += 1;
		else boxes.set(key, { address: email.to.trim(), count: 1 });
	}
	return [...boxes.values()];
}

export function clearDevEmails(): void {
	store().length = 0;
}

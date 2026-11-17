"use client";

import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type FormEvent,
} from "react";
import "./dev-inbox.css";

// The dev e-mail inbox (ADR 0011): a launcher at the bottom-right and a small dialog listing what the server's
// `inbox` mail transport "sent". Mounted by the root layout ONLY where the dev tools are on (never in
// production) and clearly marked DEV so nobody mistakes it for product UI.
//
// Message bodies are rendered as TEXT, never as HTML (a message can contain anything), and every http(s) URL
// in a body is also offered as a real link.

interface DevEmail {
	id: string;
	to: string;
	subject: string;
	text: string;
	sentAt: string;
}
interface Mailbox {
	address: string;
	count: number;
}
type State =
	"loading" | "ready" | "locked" | "wrong-token" | "limited" | "off" | "error";

const POLL_MS = 3000;
const TOKEN_KEY = "dev-tools-token";
const SEEN_KEY = "dev-tools-seen";
const URL_PATTERN = /https?:\/\/[^\s<>"')]+/g;
const CODE_PATTERN = /^\s*(\d{4,8})\s*$/gm;

const readToken = (): string => {
	try {
		return sessionStorage.getItem(TOKEN_KEY) ?? "";
	} catch {
		return "";
	}
};

/** Which messages this tab has already read: the badge does not reset on every navigation. */
const readSeen = (): ReadonlySet<string> => {
	try {
		return new Set(
			JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as string[]
		);
	} catch {
		return new Set();
	}
};

const writeSeen = (ids: string[]) => {
	try {
		sessionStorage.setItem(SEEN_KEY, JSON.stringify(ids.slice(0, 100)));
	} catch {
		// best effort
	}
};

/** Only genuine http(s) URLs become links (a `javascript:` URL cannot match, and is re-checked). */
function linksIn(text: string): string[] {
	const found = new Set<string>();
	for (const candidate of text.match(URL_PATTERN) ?? []) {
		try {
			const url = new URL(candidate);
			if (url.protocol === "http:" || url.protocol === "https:")
				found.add(candidate);
		} catch {
			// not a URL after all
		}
	}
	return [...found];
}

/** A line that is only a 4-8 digit number is a PIN in our templates; surface it. */
const codesIn = (text: string): string[] => [
	...new Set([...text.matchAll(CODE_PATTERN)].map(match => match[1])),
];

const time = (iso: string) =>
	new Date(iso).toLocaleTimeString([], {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});

export default function DevEmailInbox() {
	const [open, setOpen] = useState(false);
	const [state, setState] = useState<State>("loading");
	const [emails, setEmails] = useState<DevEmail[]>([]);
	const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
	/** "" = every address; otherwise one address's mailbox. */
	const [filter, setFilter] = useState("");
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
	const [token, setToken] = useState("");
	const [tokenDraft, setTokenDraft] = useState("");
	const launcherRef = useRef<HTMLButtonElement>(null);
	const backRef = useRef<HTMLButtonElement>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);

	// sessionStorage is browser-only: read it after mount so server and client markup agree.
	useEffect(() => {
		setSeen(readSeen());
		setToken(readToken());
	}, []);

	const load = useCallback(async () => {
		try {
			const query = filter ? `?to=${encodeURIComponent(filter)}` : "";
			const res = await fetch(`/api/v1/dev/email-inbox${query}`, {
				headers: token ? { "x-dev-tools-token": token } : {},
				credentials: "same-origin",
				cache: "no-store",
			});
			if (res.status === 404) return setState("off");
			if (res.status === 429) return setState("limited");
			if (res.status === 401) return setState(token ? "wrong-token" : "locked");
			if (!res.ok) return setState("error");
			const body = await res.json();
			const boxes = (body.data.mailboxes ?? []) as Mailbox[];
			setEmails(body.data.emails as DevEmail[]);
			setMailboxes(boxes);
			// the chosen address has no mail left (inbox cleared): back to every address
			if (filter && !boxes.some(b => b.address.toLowerCase() === filter))
				setFilter("");
			setState("ready");
		} catch {
			setState("error");
		}
	}, [token, filter]);

	// One fetch on mount / when the token changes, then live refresh while it works. It stops on anything but
	// "ready": a locked or switched-off inbox is not polled.
	useEffect(() => {
		const first = setTimeout(() => void load(), 0);
		return () => clearTimeout(first);
	}, [load]);
	useEffect(() => {
		if (state !== "ready") return;
		const timer = setInterval(() => void load(), POLL_MS);
		return () => clearInterval(timer);
	}, [state, load]);

	// Opening a message moves focus to its Back button (the clicked row is gone).
	useEffect(() => {
		if (selectedId) backRef.current?.focus();
	}, [selectedId]);

	/** Closing counts everything that was in the dialog as read. */
	const close = useCallback(() => {
		// While closed, the badge must count mail for every address, so the filter resets.
		const ids = emails.map(e => e.id);
		setSeen(prev => new Set([...prev, ...ids]));
		writeSeen([...new Set([...seen, ...ids])]);
		setFilter("");
		setSelectedId(null); // reopening starts at the list, newest first, not inside the last message
		setOpen(false);
	}, [emails, seen]);

	// Escape closes it from wherever focus is.
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") close();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [open, close]);

	// Focus moves into the dialog when it opens, and back to the launcher when it closes.
	const wasOpen = useRef(false);
	useEffect(() => {
		if (open) headingRef.current?.focus();
		else if (wasOpen.current) launcherRef.current?.focus();
		wasOpen.current = open;
	}, [open]);

	async function clearAll() {
		try {
			await fetch("/api/v1/dev/email-inbox", {
				method: "DELETE",
				headers: token ? { "x-dev-tools-token": token } : {},
				credentials: "same-origin",
			});
		} finally {
			setSelectedId(null);
			void load();
		}
	}

	function submitToken(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const value = tokenDraft.trim();
		if (!value) return;
		try {
			sessionStorage.setItem(TOKEN_KEY, value);
		} catch {
			// best effort: the token then lives only in memory for this page
		}
		setTokenDraft("");
		setState("loading");
		setToken(value);
	}

	if (state === "off") return null; // the server says the dev tools are not available here

	const selected = emails.find(e => e.id === selectedId) ?? null;
	const unread = open ? 0 : emails.filter(e => !seen.has(e.id)).length;

	return (
		<div className="dei-root" data-dev-tools="email-inbox">
			{open && (
				<div role="dialog" aria-label="Dev email inbox" className="dei-dialog">
					<div className="dei-head">
						<h2 ref={headingRef} tabIndex={-1} className="dei-title">
							Dev email inbox <span className="dei-badge">Dev</span>
						</h2>
						<div className="dei-actions">
							<button
								type="button"
								onClick={() => void clearAll()}
								aria-label="Clear all messages"
								title="Clear all"
								className="dei-icon-btn"
								disabled={state !== "ready" || emails.length === 0}
							>
								Clear
							</button>
							<button
								type="button"
								onClick={close}
								aria-label="Close dev email inbox"
								title="Close"
								className="dei-icon-btn"
							>
								Close
							</button>
						</div>
					</div>

					<div className="dei-body">
						{state === "loading" && (
							<p role="status" className="dei-note">
								Loading…
							</p>
						)}

						{(state === "locked" || state === "wrong-token") && (
							<form onSubmit={submitToken} className="dei-pad">
								<p className="dei-note">
									This is a staging deployment. Enter the dev tools token to
									read its mail.
								</p>
								<label htmlFor="dev-tools-token" className="dei-label">
									Dev tools token
								</label>
								<input
									id="dev-tools-token"
									type="password"
									autoComplete="off"
									value={tokenDraft}
									onChange={e => setTokenDraft(e.target.value)}
									aria-invalid={state === "wrong-token" ? true : undefined}
									className="dei-input"
								/>
								{state === "wrong-token" && (
									<p role="alert" className="dei-error">
										That token isn&apos;t right.
									</p>
								)}
								<button type="submit" className="dei-primary">
									Unlock
								</button>
							</form>
						)}

						{state === "limited" && (
							<p role="alert" className="dei-error dei-pad">
								Too many wrong tokens. Try again in a few minutes.
							</p>
						)}
						{state === "error" && (
							<p role="alert" className="dei-error dei-pad">
								Couldn&apos;t reach the server.
							</p>
						)}

						{state === "ready" &&
							!selected &&
							(mailboxes.length === 0 ? (
								<p className="dei-note dei-empty">
									No messages yet. Anything the app emails (an activation PIN, a
									password-reset code, a notice) shows up here.
								</p>
							) : (
								<>
									<div className="dei-filter">
										<label htmlFor="dei-mailbox" className="dei-label">
											Mailbox
										</label>
										<select
											id="dei-mailbox"
											className="dei-select"
											value={filter}
											onChange={event => setFilter(event.target.value)}
										>
											<option value="">
												All addresses (
												{mailboxes.reduce((n, box) => n + box.count, 0)})
											</option>
											{mailboxes.map(box => (
												<option
													key={box.address}
													value={box.address.toLowerCase()}
												>
													{box.address} ({box.count})
												</option>
											))}
										</select>
									</div>
									<ul className="dei-list">
										{emails.map(email => (
											<li key={email.id}>
												<button
													type="button"
													onClick={() => setSelectedId(email.id)}
													className="dei-row"
												>
													<span className="dei-row-meta">
														<span className="dei-trunc">{email.to}</span>
														<span>{time(email.sentAt)}</span>
													</span>
													<span className="dei-subject">{email.subject}</span>
												</button>
											</li>
										))}
									</ul>
								</>
							))}

						{state === "ready" && selected && (
							<article className="dei-pad">
								<button
									ref={backRef}
									type="button"
									onClick={() => {
										headingRef.current?.focus();
										setSelectedId(null);
									}}
									className="dei-back"
								>
									← Back to the list
								</button>
								<p className="dei-meta">
									To {selected.to} · {time(selected.sentAt)}
								</p>
								<h3 className="dei-msg-subject">{selected.subject}</h3>
								{codesIn(selected.text).map(code => (
									<p key={code} className="dei-code">
										Code in this message: <strong>{code}</strong>
									</p>
								))}
								<pre className="dei-text">{selected.text}</pre>
								{linksIn(selected.text).length > 0 && (
									<div>
										<p className="dei-label">Links in this message</p>
										<ul className="dei-links">
											{linksIn(selected.text).map(href => (
												<li key={href}>
													<a href={href} rel="noopener noreferrer">
														{href}
													</a>
												</li>
											))}
										</ul>
									</div>
								)}
							</article>
						)}
					</div>
				</div>
			)}

			<button
				ref={launcherRef}
				type="button"
				onClick={() => {
					if (open) return close();
					setOpen(true);
					void load(); // refresh straight away rather than waiting for the next poll
				}}
				aria-expanded={open}
				aria-label={
					unread > 0 ? `Dev email inbox, ${unread} unread` : "Dev email inbox"
				}
				title="Dev email inbox"
				className="dei-launcher"
			>
				<svg
					viewBox="0 0 24 24"
					width="22"
					height="22"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
				>
					<rect x="3" y="5" width="18" height="14" rx="2" />
					<path d="m3 7 9 6 9-6" />
				</svg>
				{unread > 0 && (
					<span aria-hidden="true" className="dei-unread">
						{unread}
					</span>
				)}
			</button>
		</div>
	);
}

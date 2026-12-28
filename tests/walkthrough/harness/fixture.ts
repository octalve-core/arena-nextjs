import {
	test as base,
	expect,
	type Locator,
	type Page,
	type Request,
} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import { settle } from "../../../e2e/accessibility";
import { installOverlay } from "./overlay";

/**
 * The only door the journey gets to the browser. It behaves like a person:
 *  - ONE navigation (`open`), after that everything is a click, a key press, the native file chooser or back/forward;
 *  - a visible cursor glides to each target, a ripple marks each press, text is typed key by key;
 *  - it OBSERVES (console, network, axe) and records; it never sends a request or touches the app itself.
 * tests/unit/walkthrough-guard.test.ts keeps the journey files from reaching around it.
 */

export type Role = "guest" | "user" | "agent";

/** "Very fast human speed": real key presses, quick. */
export const TYPE_DELAY = { min: 14, max: 34 } as const;
const MOVE_STEPS = 6;
const FIXTURES = path.join(process.cwd(), "tests/walkthrough/fixtures"); // pictures a person would pick in a file chooser
const BEAT = 90; // ms pause after a press, so the ripple and the result are visible
const API_BUDGET = 80; // calls per rolling minute before the next page load waits (the limit is 120 per address)

const ROOT = process.cwd();
export const RUN_DIR = path.join(ROOT, "out/walkthrough/_run");
const SHOTS = path.join(RUN_DIR, "screenshots");

type CoverageItem = {
	id: string;
	kind: "nav" | "page" | "api";
	role: string;
	route: string;
	reason?: string;
};
const coverage: CoverageItem[] = JSON.parse(
	fs.readFileSync(path.join(ROOT, "tests/walkthrough/coverage.json"), "utf8")
).items;

const apiMatchers = coverage
	.filter(i => i.kind === "api")
	.map(i => {
		const [method, route] = i.id.slice(4).split(" ");
		return {
			id: i.id,
			method,
			re: new RegExp("^" + route.replace(/:[A-Za-z_]+/g, "[^/]+") + "/?$"),
		};
	});

export interface Finding {
	id: string;
	step: string;
	role: Role;
	page: string;
	kind:
		| "console-error"
		| "page-error"
		| "hydration"
		| "failed-request"
		| "api-error"
		| "a11y"
		| "dead-end"
		| "no-effect"
		| "wording"
		| "other";
	severity: "High" | "Medium" | "Low";
	text: string;
}

interface StepRecord {
	n: number;
	name: string;
	caption: string;
	role: Role;
	page: string;
	startTime: number;
	endTime: number;
	screenshotPath: string;
	/** API requests the page made during this step, and the most frequent ones */
	apiCalls: number;
	apiTop: string[];
}

const slug = (s: string) =>
	s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 60);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Walkthrough {
	readonly steps: StepRecord[] = [];
	readonly findings: Finding[] = [];
	readonly ticked = new Set<string>();
	role: Role = "guest";
	private n = 0;
	private opened = false;
	private t0 = Date.now();
	private current = "";
	private allowed: { re: RegExp; why: string }[] = [];
	private axeSeen = new Set<string>();
	private apiCounts = new Map<string, number>();
	/** the same GET (query included) repeated inside one step: the page asked twice for what it already had */
	private getCounts = new Map<string, number>();
	/** when each API call of the last minute was made (the server limits calls per IP per minute) */
	private apiTimes: number[] = [];
	private pacingReported = false;
	private seenFinding = new Set<string>();

	constructor(readonly page: Page) {
		this.observe();
	}

	// ---- time ------------------------------------------------------------------------------------------------
	private now = () => (Date.now() - this.t0) / 1000;
	pause = (ms: number) => this.page.waitForTimeout(ms);
	path = () => new URL(this.page.url()).pathname;

	// ---- the one and only navigation --------------------------------------------------------------------------
	/** The single address typed into the browser. Calling it again is a bug in the journey, so it throws. */
	async open(url: string): Promise<void> {
		if (this.opened)
			throw new Error(
				"open() may be called once: after the first page everything is a click, a key press or back/forward."
			);
		this.opened = true;
		await this.page.goto(url); // the ONLY goto in the whole walkthrough
		await this.settle();
		await this.caption(this.lastCaption); // the overlay did not exist before this first page
	}

	// ---- steps -------------------------------------------------------------------------------------------------
	as(role: Role): void {
		this.role = role;
	}

	async step(
		name: string,
		caption: string,
		body: () => Promise<void>
	): Promise<void> {
		this.n += 1;
		this.current = name;
		this.allowed = [];
		const rec: StepRecord = {
			n: this.n,
			name,
			caption,
			role: this.role,
			page: "",
			startTime: this.now(),
			endTime: 0,
			screenshotPath: "",
			apiCalls: 0,
			apiTop: [],
		};
		this.apiCounts = new Map();
		this.getCounts = new Map();
		await this.caption(caption);
		try {
			await body();
			await this.settle();
		} catch (error) {
			const text = String((error as Error).message ?? error).split("\n")[0];
			const waiting = [...this.inflight.entries()].map(
				([r, at]) =>
					`${r.method()} ${new URL(r.url()).pathname} (${Math.round((Date.now() - at) / 1000)}s)`
			);
			this.record(
				"other",
				"High",
				`Step failed: ${text}${waiting.length ? `; still waiting for ${waiting.join(", ")}` : ""}`
			);
			rec.endTime = this.now();
			rec.page = this.path();
			this.steps.push(rec);
			await this.flush();
			throw error;
		}
		rec.page = this.path();
		this.tickPage();
		this.recordApiLoad(rec);
		await this.caption(caption); // a full page load during the step would have reset the bar
		const file = `${String(this.n).padStart(3, "0")}-${slug(name)}.png`;
		rec.screenshotPath = path.join("screenshots", file);
		await this.page.screenshot({ path: path.join(SHOTS, file) });
		await this.axe();
		rec.endTime = this.now();
		this.steps.push(rec);
	}

	private inflight = new Map<Request, number>();
	private lastCaption = "";
	/** How chatty was the page? A person's browsing is rate limited per IP, so calls per step matter. */
	private recordApiLoad(rec: StepRecord): void {
		const entries = [...this.apiCounts.entries()].sort((a, b) => b[1] - a[1]);
		rec.apiCalls = entries.reduce((n, [, c]) => n + c, 0);
		rec.apiTop = entries.slice(0, 4).map(([k, c]) => `${c} x ${k}`);
		for (const [url, count] of this.getCounts)
			if (count > 1)
				this.record(
					"other",
					"Low",
					`Duplicate fetch: ${count} x ${url} in one step`
				);
		if (rec.apiCalls > 40)
			this.record(
				"other",
				"Medium",
				`Chatty page: ${rec.apiCalls} API requests in one step (${rec.apiTop.join(", ")})`
			);
	}

	private async caption(text: string) {
		this.lastCaption = text;
		await this.page
			.evaluate(
				([n, role, t]) => (window as any).__wtCaption?.(n, 0, role, t),
				[this.n, this.role, text] as const
			)
			.catch(() => {});
	}

	// ---- human actions -----------------------------------------------------------------------------------------
	private async glide(target: Locator): Promise<void> {
		await target.scrollIntoViewIfNeeded();
		const box = await target.boundingBox();
		if (!box) throw new Error("Nothing to point at: the element has no box.");
		const x = box.x + box.width * rand(0.35, 0.65);
		const y = box.y + box.height * rand(0.35, 0.65);
		await this.page.mouse.move(x, y, { steps: MOVE_STEPS });
	}

	/**
	 * The API answers 429 once one address makes more than 120 calls in a minute, and a page load makes 8 to 25
	 * of them. A person reading a page between clicks stays far below that; the walkthrough would not, so before an
	 * action that loads a page it waits until the last minute's calls leave room for one more page. This is
	 * reading time, not a way around the limit: the limit itself, and the pages that make so many calls, are
	 * reported as findings.
	 */
	private async pace(): Promise<void> {
		for (;;) {
			const cutoff = Date.now() - 60_000;
			this.apiTimes = this.apiTimes.filter(at => at > cutoff);
			if (this.apiTimes.length < API_BUDGET) return;
			if (!this.pacingReported) {
				this.pacingReported = true;
				this.record(
					"other",
					"Medium",
					`Pacing needed: browsing at this speed makes more than ${API_BUDGET} API calls a minute (the server answers 429 above 120 per address), so the walkthrough waits between pages. The pages' own request counts are listed as "Chatty page" findings`
				);
			}
			await this.pause(this.apiTimes[0] + 60_000 - Date.now() + 100);
		}
	}

	/** Picks a file in a file chooser, the way a person does (the picture sits next to the chapters). */
	async chooseFile(target: Locator, file: string): Promise<void> {
		await this.pace();
		await target.setInputFiles(path.join(FIXTURES, file));
		await this.pause(BEAT);
	}

	async click(target: Locator): Promise<void> {
		await this.pace();
		await this.glide(target);
		await target.click();
		await this.pause(BEAT);
	}

	/** Clicks the field, then types key by key at human speed. `replace` selects what is there first (Ctrl+A). */
	async type(
		field: Locator,
		text: string,
		opts: { replace?: boolean } = {}
	): Promise<void> {
		await this.click(field);
		if (opts.replace) {
			await this.page.keyboard.press("Control+A");
			await this.page.keyboard.press("Backspace");
		}
		await field.pressSequentially(text, {
			delay: rand(TYPE_DELAY.min, TYPE_DELAY.max),
		});
	}

	/** Types into whatever has focus (an OTP box that moves on by itself), key by key at human speed. */
	async typeHere(text: string): Promise<void> {
		await this.page.keyboard.type(text, {
			delay: rand(TYPE_DELAY.min, TYPE_DELAY.max),
		});
	}

	async press(key: string): Promise<void> {
		await this.page.keyboard.press(key);
		await this.pause(BEAT);
	}

	async choose(
		select: Locator,
		option: string | { label: string } | { index: number }
	): Promise<void> {
		await this.glide(select);
		await select.selectOption(option as any);
		await this.pause(BEAT);
	}

	/** Opens the native file chooser from a real click on `trigger`, and picks `files` in it. */
	async upload(trigger: Locator, files: string | string[]): Promise<void> {
		await this.glide(trigger);
		const [chooser] = await Promise.all([
			this.page.waitForEvent("filechooser"),
			trigger.click(),
		]);
		await chooser.setFiles(files);
		await this.pause(BEAT);
	}

	async back(): Promise<void> {
		await this.pace();
		await this.page.goBack();
		await this.settle();
	}
	async forward(): Promise<void> {
		await this.pace();
		await this.page.goForward();
		await this.settle();
	}

	/** What a person reads off the screen. */
	async read(target: Locator): Promise<string> {
		await target.waitFor();
		return (await target.innerText()).trim();
	}

	/** The internal links a person can SEE right now (what they could click), as normalised paths. */
	async visibleLinks(): Promise<string[]> {
		const hrefs = await this.page
			.locator("a[href^='/']:visible")
			.evaluateAll(as => as.map(a => a.getAttribute("href") ?? ""));
		return [
			...new Set(hrefs.map(h => h.split(/[?#]/)[0].replace(/\/$/, "") || "/")),
		];
	}

	async settle(): Promise<void> {
		await this.page.waitForLoadState("domcontentloaded");
		await this.page
			.locator("#app-preloader[data-hidden='true']")
			.waitFor({ state: "attached", timeout: 4000 })
			.catch(() => {});
		await this.page
			.waitForLoadState("networkidle", { timeout: 3000 })
			.catch(() => {});
		await this.pause(60);
	}

	/**
	 * The next browser confirm box ("Do you want to delete this?") is read and answered OK, as a person would.
	 * Call it just before the click that raises the box. A box whose text is not the expected one is dismissed
	 * and reported, so an unexpected question is never agreed to.
	 */
	confirmNext(expected: RegExp): void {
		this.page.once("dialog", dialog => {
			const text = dialog.message();
			if (dialog.type() === "confirm" && expected.test(text))
				return void dialog.accept();
			this.record(
				"other",
				"High",
				`Unexpected browser ${dialog.type()} box: "${text.slice(0, 120)}"`
			);
			void dialog.dismiss();
		});
	}

	/** Declares that a failing request/console error in THIS step is the point of it (e.g. a wrong password). */
	expectFailure(urlPattern: RegExp, why: string): void {
		this.allowed.push({ re: urlPattern, why });
	}

	/** Records a finding the journey itself noticed (a click that did nothing, a typo on screen, a dead end). */
	note(
		kind: Finding["kind"],
		severity: Finding["severity"],
		text: string
	): void {
		this.record(kind, severity, text);
	}

	// ---- coverage ----------------------------------------------------------------------------------------------
	tick(id: string): void {
		if (coverage.some(i => i.id === id)) this.ticked.add(id);
	}
	/** Whether this role has opened the page by any means (a link, a button, a dialog). */
	hasOpened(route: string): boolean {
		return this.ticked.has(`page:${this.role}:${route}`);
	}
	tickNav(name: string): void {
		this.tick(`nav:${this.role}:${name}`);
	}
	private tickPage(): void {
		// a Mongo id in the address is the matrix's [id] (e.g. /users/profile/<24 hex> is /users/profile/[id])
		const generic = this.path()
			.split("/")
			.map(part => (/^[0-9a-f]{24}$/i.test(part) ? "[id]" : part))
			.join("/")
			.replace(/\/$/, "");
		const exact = `page:${this.role}:${generic || "/"}`;
		if (coverage.some(i => i.id === exact)) return this.tick(exact);
		// some dynamic pages take a name, not an id (/wallets/wallet-funding/monnify): the matrix writes it [id] too
		this.tick(exact.replace(/\/[^/]+$/, "/[id]"));
	}

	// ---- observation -------------------------------------------------------------------------------------------
	private record(
		kind: Finding["kind"],
		severity: Finding["severity"],
		text: string
	): void {
		const where = this.page.isClosed() ? "" : this.path();
		const key = `${kind}|${where}|${text}`;
		if (this.seenFinding.has(key)) return;
		this.seenFinding.add(key);
		this.findings.push({
			id: `F-${String(this.findings.length + 1).padStart(3, "0")}`,
			step: this.current,
			role: this.role,
			page: where,
			kind,
			severity,
			text,
		});
	}

	/** A timestamped account of what the browser did, kept with the run's evidence (browser.log). */
	private browserLog(line: string): void {
		try {
			fs.mkdirSync(RUN_DIR, { recursive: true });
			fs.appendFileSync(
				path.join(RUN_DIR, "browser.log"),
				`${this.now().toFixed(1)}s [${this.current || "-"}] ${line}\n`
			);
		} catch {
			/* the log is evidence, never a reason to fail the run */
		}
	}

	private observe(): void {
		const { page } = this;
		page.on("console", msg =>
			this.browserLog(`console.${msg.type()} ${msg.text().slice(0, 300)}`)
		);
		page.on("request", req => {
			if (new URL(req.url()).pathname.startsWith("/api/v1/"))
				this.browserLog(`> ${req.method()} ${new URL(req.url()).pathname}`);
		});
		page.on("response", res => {
			if (new URL(res.url()).pathname.startsWith("/api/v1/"))
				this.browserLog(
					`< ${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}`
				);
		});
		page.on("request", req => {
			const url = new URL(req.url());
			if (
				url.pathname.startsWith("/api/v1/") &&
				!url.pathname.startsWith("/api/v1/dev/")
			) {
				const key = `${req.method()} ${url.pathname}`;
				this.apiCounts.set(key, (this.apiCounts.get(key) ?? 0) + 1);
				if (req.method() === "GET") {
					// the query, whitespace left out (some client URLs are written across lines)
					const full = `GET ${url.pathname}${url.search}`.replace(/\s+/g, "");
					this.getCounts.set(full, (this.getCounts.get(full) ?? 0) + 1);
				}
				this.apiTimes.push(Date.now());
			}
		});
		page.on("pageerror", e =>
			this.record("page-error", "High", e.message.split("\n")[0])
		);
		page.on("console", msg => {
			const text = msg.text();
			if (/hydrat/i.test(text))
				return this.record("hydration", "High", text.slice(0, 300));
			if (msg.type() !== "error") return;
			if (/Failed to load resource/.test(text)) return; // reported once, with its URL, by the response handler
			if (this.allowed.some(a => a.re.test(text))) return;
			this.record("console-error", "Medium", text.slice(0, 300));
		});
		// what is still waiting for an answer, so a step that fails says what the page was waiting for
		page.on("request", req => {
			if (new URL(req.url()).pathname.startsWith("/api/"))
				this.inflight.set(req, Date.now());
		});
		page.on("requestfinished", req => this.inflight.delete(req));
		page.on("requestfailed", req => {
			this.inflight.delete(req);
			const url = req.url();
			if (this.allowed.some(a => a.re.test(url))) return;
			const external = !url.startsWith(
				new URL(page.url() || "http://x").origin
			);
			this.record(
				"failed-request",
				external ? "Low" : "Medium",
				`${req.method()} ${url.slice(0, 160)}: ${req.failure()?.errorText}`
			);
		});
		page.on("response", res => {
			const url = new URL(res.url());
			const method = res.request().method();
			if (url.pathname.startsWith("/api/v1/")) {
				const hit = apiMatchers.find(
					m => m.method === method && m.re.test(url.pathname)
				);
				if (hit) this.ticked.add(hit.id);
			}
			const status = res.status();
			if (status < 400 || !url.pathname.startsWith("/")) return;
			if (this.allowed.some(a => a.re.test(res.url()))) return;
			if (url.origin !== new URL(page.url() || res.url()).origin) return;
			if (url.pathname.startsWith("/api/v1/dev/")) return; // the widget polls; its states are its own
			this.record(
				status >= 500 ? "api-error" : "failed-request",
				status >= 500 ? "High" : "Medium",
				`${method} ${url.pathname} answered ${status}`
			);
		});
	}

	private async axe(): Promise<void> {
		const key = `${this.role}:${this.path()}`;
		if (this.axeSeen.has(key)) return;
		this.axeSeen.add(key);
		try {
			await settle(this.page);
			// legacy mode scans in THIS page: the default opens a blank second page per scan (and a second video)
			const result = await new AxeBuilder({ page: this.page })
				.setLegacyMode(true)
				.exclude("#wt-root")
				.exclude("[data-dev-tools]")
				.analyze();
			for (const v of result.violations)
				this.record(
					"a11y",
					v.impact === "critical" || v.impact === "serious" ? "Medium" : "Low",
					`${v.id} (${v.impact}, ${v.nodes.length} node${v.nodes.length === 1 ? "" : "s"}): ${v.help} [${v.nodes
						.slice(0, 2)
						.map(n => n.target.join(" "))
						.join(" | ")}]`
				);
		} catch {
			/* a page mid-navigation cannot be scanned; the next visit will be */
		}
	}

	// ---- output ------------------------------------------------------------------------------------------------
	async flush(): Promise<void> {
		fs.mkdirSync(RUN_DIR, { recursive: true });
		const w = (f: string, data: unknown) =>
			fs.writeFileSync(
				path.join(RUN_DIR, f),
				JSON.stringify(data, null, "\t") + "\n"
			);
		w(
			"timeline.json",
			this.steps.map(s => ({
				stepName: `${String(s.n).padStart(3, "0")} ${s.name}`,
				startTime: +s.startTime.toFixed(2),
				endTime: +s.endTime.toFixed(2),
				screenshotPath: s.screenshotPath,
			}))
		);
		w("steps.json", this.steps);
		w("findings.json", this.findings);
		w("ticked.json", [...this.ticked].sort());
	}
}

export const test = base.extend<{ wt: Walkthrough }>({
	wt: async ({ page, context }, use) => {
		fs.rmSync(RUN_DIR, { recursive: true, force: true });
		fs.mkdirSync(SHOTS, { recursive: true });
		await context.addInitScript(installOverlay);
		const wt = new Walkthrough(page);
		await use(wt);
		await wt.flush();
	},
});

export { expect };

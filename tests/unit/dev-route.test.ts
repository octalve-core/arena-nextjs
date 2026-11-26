import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { clearDevEmails, recordDevEmail } from "@/server/lib/dev-inbox";

// No database in unit tests: the wrong-token counts are kept in memory here (PostgreSQL's own are tested in
// tests/postgres/rate-limit-repository.test.ts).
vi.mock("@/server/repositories/rate-limit.repository", async () => ({
	rateLimitRepository: (
		await import("@/server/lib/secret-gate")
	).memoryCounters(),
}));

let handleApi: (request: Request) => Promise<Response>;
beforeAll(async () => {
	({ handleApi } = await import("@/server/http/app"));
});

afterEach(() => {
	clearDevEmails();
	vi.unstubAllEnvs();
});

const call = (init?: RequestInit, ip = "10.0.0.1") =>
	handleApi(
		new Request("http://localhost:3100/api/v1/dev/email-inbox", {
			...init,
			headers: { "x-real-ip": ip, ...(init?.headers as object) },
		})
	);

const seed = () =>
	recordDevEmail({ to: "a@x.test", subject: "PIN", text: "123456" });

describe("/api/v1/dev/email-inbox", () => {
	it("answers 404 in production, even with DEV_TOOLS=true and a token", async () => {
		vi.stubEnv("APP_ENV", "production");
		vi.stubEnv("DEV_TOOLS", "true");
		vi.stubEnv("DEV_TOOLS_TOKEN", "secret");
		seed();
		const res = await call({ headers: { "x-dev-tools-token": "secret" } });
		expect(res.status).toBe(404);
		expect(await res.text()).not.toContain("123456");
		expect((await call({ method: "DELETE" })).status).toBe(404);
	});

	it("is open on a developer machine, never cached", async () => {
		vi.stubEnv("APP_ENV", "development");
		seed();
		const res = await call();
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe("no-store");
		const body = await res.json();
		expect(body.data.emails[0]).toMatchObject({
			to: "a@x.test",
			subject: "PIN",
		});
		expect(body.data.mode).toBe("development");
	});

	it("filters one mailbox with ?to= and always lists every mailbox with its count", async () => {
		vi.stubEnv("APP_ENV", "development");
		recordDevEmail({ to: "ada@x.test", subject: "A1", text: "t" });
		recordDevEmail({ to: "bob@x.test", subject: "B1", text: "t" });
		recordDevEmail({ to: "ada@x.test", subject: "A2", text: "t" });
		const all = (await (await call()).json()).data;
		expect(all.emails).toHaveLength(3);
		expect(all.mailboxes).toEqual([
			{ address: "ada@x.test", count: 2 },
			{ address: "bob@x.test", count: 1 },
		]);
		const res = await handleApi(
			new Request(
				"http://localhost:3100/api/v1/dev/email-inbox?to=ADA%40x.test",
				{ headers: { "x-real-ip": "10.0.0.9" } }
			)
		);
		const one = (await res.json()).data;
		expect(one.emails.map((e: { subject: string }) => e.subject)).toEqual([
			"A2",
			"A1",
		]);
		expect(one.mailboxes).toHaveLength(2); // the filter list is never narrowed
	});

	it("DELETE clears the inbox", async () => {
		vi.stubEnv("APP_ENV", "development");
		seed();
		expect((await call({ method: "DELETE" })).status).toBe(200);
		const body = await (await call()).json();
		expect(body.data.emails).toEqual([]);
	});

	it("refuses a cross-origin DELETE with a parsed origin check (lookalike hosts too)", async () => {
		vi.stubEnv("APP_ENV", "development");
		seed();
		for (const origin of [
			"http://evil.test",
			"http://evil-localhost:3100.com",
			"http://localhost:3100.evil.test",
			"not a url",
		]) {
			const res = await call({
				method: "DELETE",
				headers: { origin, host: "localhost:3100" },
			});
			expect(res.status, origin).toBe(403);
		}
		const ok = await call({
			method: "DELETE",
			headers: { origin: "http://localhost:3100", host: "localhost:3100" },
		});
		expect(ok.status).toBe(200);
	});

	describe("on staging", () => {
		const staging = () => {
			vi.stubEnv("APP_ENV", "staging");
			vi.stubEnv("DEV_TOOLS", "true");
			vi.stubEnv("DEV_TOOLS_TOKEN", "s3cret-token");
		};

		it("needs the token: none -> 401 (free), wrong -> 401, right -> 200", async () => {
			staging();
			seed();
			expect((await call(undefined, "10.1.0.1")).status).toBe(401);
			expect(
				(await call({ headers: { "x-dev-tools-token": "nope" } }, "10.1.0.1"))
					.status
			).toBe(401);
			const res = await call(
				{ headers: { "x-dev-tools-token": "s3cret-token" } },
				"10.1.0.1"
			);
			expect(res.status).toBe(200);
		});

		it("is 404 when switched on without a token (never 'open')", async () => {
			vi.stubEnv("APP_ENV", "staging");
			vi.stubEnv("DEV_TOOLS", "true");
			vi.stubEnv("DEV_TOOLS_TOKEN", "");
			expect((await call()).status).toBe(404);
		});

		it("rate-limits wrong tokens per IP (5), refunds a correct one, and compares exactly", async () => {
			staging();
			const wrong = (ip: string, token: string) =>
				call({ headers: { "x-dev-tools-token": token } }, ip);
			// a prefix of the real token is wrong
			expect((await wrong("10.2.0.1", "s3cret")).status).toBe(401);
			for (let i = 0; i < 4; i++) await wrong("10.2.0.1", "bad");
			expect((await wrong("10.2.0.1", "bad")).status).toBe(429);
			// even the right token is refused while limited
			expect((await wrong("10.2.0.1", "s3cret-token")).status).toBe(429);
			// another IP is unaffected, and a correct token resets its own counter
			for (let i = 0; i < 4; i++) await wrong("10.2.0.2", "bad");
			expect((await wrong("10.2.0.2", "s3cret-token")).status).toBe(200);
			for (let i = 0; i < 4; i++) await wrong("10.2.0.2", "bad");
			expect((await wrong("10.2.0.2", "s3cret-token")).status).toBe(200);
		});

		it("DELETE needs the token too", async () => {
			staging();
			seed();
			expect((await call({ method: "DELETE" }, "10.3.0.1")).status).toBe(401);
			const ok = await call(
				{ method: "DELETE", headers: { "x-dev-tools-token": "s3cret-token" } },
				"10.3.0.1"
			);
			expect(ok.status).toBe(200);
		});
	});
});

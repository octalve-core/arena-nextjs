import { test, expect, type Walkthrough } from "./harness/fixture";
import { readMail } from "./flows/inbox";
import { signIn } from "./flows/auth";

/**
 * DEVELOPMENT LOOP ONLY (WT_SPEC=scratch). Runs ONE chapter against the servers and the data a full run left
 * behind, so a chapter can be written and fixed in about a minute instead of a full three-minute run. Nothing
 * from here is ever a deliverable: only journey.spec.ts, from an empty database, is.
 *
 *   pnpm walkthrough:scratch                 (uses CHAPTER from the environment, e.g. CHAPTER=agent-products)
 */
const CHAPTER = process.env.CHAPTER ?? "";
const OWNER_EMAIL = "ada.owner@example.test";
const USER_EMAIL = "tunde.bello@example.test";
const USER_PASSWORD = "Fresh#Pass2027";

test(`scratch: ${CHAPTER}`, async ({ wt }) => {
	const { page } = wt;
	const asUser = CHAPTER.startsWith("user-");

	wt.as("guest");
	await wt.step("Scratch: open the login page", "Development run", async () => {
		await wt.open("/login");
	});

	if (asUser) {
		wt.as("user");
		await wt.step("Scratch: customer signs in", "Development run", async () => {
			await signIn(wt, USER_EMAIL, USER_PASSWORD);
		});
	} else {
		let password = "";
		await wt.step(
			"Scratch: read the agent's password",
			"Development run",
			async () => {
				password = (
					await readMail(wt, { to: OWNER_EMAIL, subject: "Your login details" })
				).text.match(/(@Pass\d+)/)![1];
			}
		);
		wt.as("agent");
		await wt.step("Scratch: agent signs in", "Development run", async () => {
			await signIn(wt, OWNER_EMAIL, password);
		});
	}

	const chapters = await import("./flows/chapters");
	const run = (chapters as Record<string, unknown>)[
		CHAPTER.replace(/-([a-z])/g, (_m, c) => c.toUpperCase())
	];
	expect(typeof run, `no chapter named ${CHAPTER} in flows/chapters.ts`).toBe(
		"function"
	);
	await (run as (wt: Walkthrough) => Promise<void>)(wt);
});

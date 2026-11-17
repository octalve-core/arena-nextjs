import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ADR 0015, stage 1: repositories everywhere. Code outside `src/server/repositories/` must not import a Mongoose
 * model, so that moving a module to PostgreSQL means writing its repository and nothing else. Today 18 files still
 * do; this list is the work left. It can only SHRINK: a new import of a model outside a repository fails the first
 * test, and a file that no longer needs a model it is listed for fails the second (delete the entry), so the list
 * always tells the truth. The goal is the empty list.
 */
const LEFT: Record<string, string[]> = {
	"middleware/auth.ts": ["apikey", "jwt-token", "login", "user"],
	"middleware/idempotency.ts": ["idempotency-key"],
	"modules/airtime/airtime-converter.controller.ts": [
		"airtime-converter",
		"conversion-number",
		"use-case",
		"user",
	],
	"modules/data/data.controller.ts": ["data-plan"],
	"modules/direct/direct.controller.ts": ["education-plan"],
	"modules/education/education.controller.ts": ["content", "education-plan"],
	"modules/faqs/faqs.routes.ts": ["faq"],
	"modules/feedback/feedback.controller.ts": ["contact"],
	"modules/keys/keys.controller.ts": ["apikey"],
	"modules/notification/notification.controller.ts": ["notification", "user"],
	"modules/settings/settings.routes.ts": ["settings"],
	"modules/setup/setup.routes.ts": ["setup-lock", "user"],
	"modules/transactions/transactions.controller.ts": [
		"apikey",
		"transaction",
		"user",
		"webhook",
	],
	"modules/transactions/transactions.routes.ts": ["transaction"],
	"modules/upgrade/upgrade.controller.ts": ["become-agent", "use-case"],
	"modules/usecase/usecase.routes.ts": ["use-case"],
	"modules/user/user.controller.ts": [
		"activity",
		"content",
		"jwt-token",
		"login",
		"manual-account",
		"referral",
		"transaction",
		"use-case",
		"user",
		"wallet-history",
	],
	"modules/wallet/wallet.controller.ts": [
		"bonus",
		"card",
		"notification",
		"pending-history",
		"transaction",
		"use-case",
		"user",
		"wallet-history",
	],
};

const server = path.resolve(__dirname, "../../src/server");
const sources = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
		const full = path.join(dir, e.name);
		if (e.isDirectory()) return sources(full);
		return /\.tsx?$/.test(e.name) ? [full] : [];
	});

/** The models a file imports (static or dynamic), by file name without `.model`. */
const modelsImportedBy = (file: string): string[] => {
	const text = fs.readFileSync(file, "utf8");
	const found = new Set<string>();
	for (const m of text.matchAll(
		/(?:from\s+|import\()["'](?:[./]*|@\/server\/)models\/([a-z-]+)\.model["']/g
	))
		found.add(m[1]);
	return [...found].sort();
};

const outside = sources(server).filter(
	f =>
		!f.startsWith(path.join(server, "repositories")) &&
		!f.startsWith(path.join(server, "models"))
);
const actual = Object.fromEntries(
	outside
		.map(f => [path.relative(server, f), modelsImportedBy(f)] as const)
		.filter(([, models]) => models.length > 0)
);

describe("models are reached through repositories (ADR 0015, stage 1)", () => {
	it("no file imports a model outside src/server/repositories unless it is on the list of work left", () => {
		const newOffences = Object.entries(actual).flatMap(([file, models]) =>
			models
				.filter(model => !(LEFT[file] ?? []).includes(model))
				.map(
					model => `${file} imports the ${model} model: use or add a repository`
				)
		);
		expect(newOffences).toEqual([]);
	});

	it("the list of work left has no finished entries (delete a line when its file stops importing the model)", () => {
		const stale = Object.entries(LEFT).flatMap(([file, models]) =>
			models
				.filter(model => !(actual[file] ?? []).includes(model))
				.map(model => `${file} no longer imports ${model}: remove it from LEFT`)
		);
		expect(stale).toEqual([]);
	});
});

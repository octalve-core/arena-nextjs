import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ISS-0025: balances are changed by ONE piece of code, `walletRepository`, as single atomic updates. The way to
 * keep it that way is that nothing else can reach the wallet collection at all: no other file imports the wallet
 * model, so no module can write a balance read-then-write again.
 */
const server = path.resolve(__dirname, "../../src/server");
const sources = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
		const full = path.join(dir, e.name);
		if (e.isDirectory()) return sources(full);
		return /\.tsx?$/.test(e.name) ? [full] : [];
	});

describe("the wallet repository is the only way to the wallet collection", () => {
	it("no file outside src/server/repositories imports the wallet model", () => {
		const offenders = sources(server)
			.filter(f => !f.startsWith(path.join(server, "repositories")))
			.filter(f => !f.startsWith(path.join(server, "models")))
			.filter(f => /models\/wallet\.model["']/.test(fs.readFileSync(f, "utf8")))
			.map(f => path.relative(server, f));
		expect(offenders).toEqual([]);
	});

	it("no file outside the wallet repository computes a balance and writes it back", () => {
		const offenders = sources(server)
			.filter(f => !f.endsWith("repositories/wallet.repository.ts"))
			.filter(f =>
				/\b(available|test_available|bonus|commission|referral)\s*:\s*Number\([^)]*\)\s*[-+]/.test(
					fs
						.readFileSync(f, "utf8")
						.split("\n")
						.filter(l => !l.trim().startsWith("//"))
						.join("\n")
				)
			)
			.map(f => path.relative(server, f));
		expect(offenders).toEqual([]);
	});
});

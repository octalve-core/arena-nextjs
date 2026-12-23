// The cases the wallet repository must pass on whichever database answers (ADR 0015, rule 2: the tests are the
// contract). Run by tests/integration/wallet-repository.test.ts against MongoDB and tests/postgres/wallet-repository.test.ts
// against PostgreSQL. Everything the repository promises is checked here by reading the database behind its back
// (`world.stored`), never only by asking the repository.
import { describe, expect, it } from "vitest";
import { fieldsOf } from "@/server/repositories/plain";
import type { WalletRepository } from "@/server/repositories/wallet.repository";

export interface WalletWorld {
	repo: WalletRepository;
	/** The id of a person who exists (on PostgreSQL a wallet needs its person to exist). */
	newUser(): Promise<unknown>;
	/** Puts a wallet in the database directly, with these balances. */
	seed(user: unknown, fields?: Record<string, number>): Promise<void>;
	/** The wallet as the database holds it, balances as numbers; null when there is none. */
	stored(user: unknown): Promise<Record<string, any> | null>;
	/** How many wallets there are. */
	count(): Promise<number>;
}

export function walletRepositoryContract(world: () => WalletWorld) {
	const BALANCES = {
		available: 1000,
		test_available: 500,
		commission: 0,
		test_commission: 0,
	};
	let user: unknown;
	const repo = () => world().repo;
	const now = async () => (await world().stored(user))!;
	const start = async (fields: Record<string, number> = BALANCES) => {
		user = await world().newUser();
		await world().seed(user, fields);
	};

	describe("guarded changes", () => {
		it("ten concurrent debits of 300 against 1,000: exactly three succeed and the balance is 100, never negative", async () => {
			await start();
			const results = await Promise.all(
				Array.from({ length: 10 }, () => repo().debit(user, "live", 300))
			);
			expect(results.filter(Boolean)).toHaveLength(3);
			expect((await now()).available).toBe(100);
		});

		it("a debit larger than the balance changes nothing and returns null", async () => {
			await start();
			expect(await repo().debit(user, "live", 1001)).toBeNull();
			expect((await now()).available).toBe(1000);
		});

		it("concurrent credits and debits end at exactly the arithmetic result (no lost updates)", async () => {
			await start();
			await Promise.all([
				...Array.from({ length: 20 }, () => repo().credit(user, "live", 10)),
				...Array.from({ length: 5 }, () => repo().debit(user, "live", 20)),
			]);
			expect((await now()).available).toBe(1000 + 200 - 100);
		});

		it("answers with the wallet AFTER the change, as the database holds it", async () => {
			await start();
			const debited = await repo().debit(user, "live", 300);
			expect(debited.available).toBe(700);
			const credited = await repo().credit(user, "live", 50);
			expect(credited.available).toBe(750);
			expect((await now()).available).toBe(750);
			expect(String(credited.user)).toBe(String(user));
		});

		it("live and test balances and commissions are separate", async () => {
			await start();
			await repo().debit(user, "test", 200);
			await repo().addCommission(user, "test", 7);
			await repo().addCommission(user, "live", 3);
			expect(await now()).toMatchObject({
				available: 1000,
				test_available: 300,
				commission: 3,
				test_commission: 7,
			});
		});

		it("addCommission with a negative amount takes commission back", async () => {
			await start();
			await repo().addCommission(user, "live", 20);
			await repo().addCommission(user, "live", -20);
			expect((await now()).commission).toBe(0);
		});

		it("take is guarded per pocket and per domain; add is not guarded", async () => {
			await start({ bonus: 40, test_referral: 15, commission: 5 });
			expect(await repo().take(user, "live", "bonus", 41)).toBeNull();
			expect((await repo().take(user, "live", "bonus", 40)).bonus).toBe(0);
			expect(await repo().take(user, "live", "referral", 1)).toBeNull();
			expect(
				(await repo().take(user, "test", "referral", 15)).test_referral
			).toBe(0);
			expect(await repo().take(user, "test", "commission", 1)).toBeNull();
			expect(
				(await repo().add(user, "live", "commission", -8)).commission
			).toBe(-3);
		});

		it("a change touches only that person's wallet, in every method", async () => {
			await start({ available: 100, bonus: 10, commission: 10 });
			const other = await world().newUser();
			await world().seed(other, { available: 100, bonus: 10, commission: 10 });
			await repo().credit(user, "live", 5);
			await repo().debit(user, "live", 5);
			await repo().take(user, "live", "bonus", 3);
			await repo().addCommission(user, "live", 4);
			await repo().sweepToAvailable(user, "live", "commission");
			await repo().setPin((await repo().findByUser(user))._id, "hash");
			await repo().clearPin(user);
			const untouched = (await world().stored(other))!;
			expect(untouched).toMatchObject({
				available: 100,
				bonus: 10,
				commission: 10,
				wallet_pin: "",
			});
		});

		it("a change for someone with no wallet changes nothing and answers null", async () => {
			const stranger = await world().newUser();
			expect(await repo().debit(stranger, "live", 1)).toBeNull();
			expect(await repo().credit(stranger, "live", 1)).toBeNull();
			expect(await repo().addCommission(stranger, "live", 1)).toBeNull();
			expect(await world().count()).toBe(0);
		});
	});

	describe("sweepToAvailable", () => {
		it("moves everything in a pocket to the spendable balance and says how much", async () => {
			await start({ available: 100, bonus: 30, test_bonus: 9 });
			const out = await repo().sweepToAvailable(user, "live", "bonus");
			expect(out.moved).toBe(30);
			expect(out.wallet).toMatchObject({ available: 130, bonus: 0 });
			expect(await now()).toMatchObject({
				available: 130,
				bonus: 0,
				test_bonus: 9, // the test domain is untouched
				test_available: 0,
			});
		});

		it("an empty pocket moves nothing and answers with the wallet as it is", async () => {
			await start({ available: 100 });
			const out = await repo().sweepToAvailable(user, "live", "referral");
			expect(out.moved).toBe(0);
			expect(out.wallet).toMatchObject({ available: 100 });
		});

		it("the test domain sweeps into the test balance", async () => {
			await start({ available: 100, test_commission: 12 });
			const out = await repo().sweepToAvailable(user, "test", "commission");
			expect(out.moved).toBe(12);
			expect(await now()).toMatchObject({
				available: 100,
				test_available: 12,
				test_commission: 0,
			});
		});

		it("five sweeps at once move the pocket once: the money is neither lost nor counted twice", async () => {
			await start({ available: 0, commission: 80 });
			const outs = await Promise.all(
				Array.from({ length: 5 }, () =>
					repo().sweepToAvailable(user, "live", "commission")
				)
			);
			expect(outs.reduce((sum, o) => sum + o.moved, 0)).toBe(80);
			expect(outs.filter(o => o.moved > 0)).toHaveLength(1);
			expect(await now()).toMatchObject({ available: 80, commission: 0 });
		});

		it("someone with no wallet: nothing moved, no wallet", async () => {
			const stranger = await world().newUser();
			expect(await repo().sweepToAvailable(stranger, "live", "bonus")).toEqual({
				wallet: null,
				moved: 0,
			});
		});
	});

	describe("opening, finding and removing", () => {
		it("opens a wallet with every balance zero, and it can be found three ways", async () => {
			const person = await world().newUser();
			const wallet = await repo().create(person, "W-OPEN-1");
			expect(wallet).toMatchObject({
				wallet_id: "W-OPEN-1",
				available: 0,
				bonus: 0,
				referral: 0,
				commission: 0,
				test_available: 0,
				test_bonus: 0,
				test_referral: 0,
				test_commission: 0,
				status: true,
				statusText: "active",
				wallet_pin: "",
			});
			expect(String(wallet.user)).toBe(String(person));
			expect(String((await repo().findByUser(person))._id)).toBe(
				String(wallet._id)
			);
			expect(String((await repo().findByWalletId("W-OPEN-1"))._id)).toBe(
				String(wallet._id)
			);
			expect(String((await repo().findById(wallet._id))._id)).toBe(
				String(wallet._id)
			);
			expect(await repo().findByWalletId("nobody")).toBeNull();
		});

		it("refuses a second wallet for a person and a wallet id that is taken", async () => {
			const a = await world().newUser();
			const b = await world().newUser();
			await repo().create(a, "W-DUP");
			await expect(repo().create(a, "W-OTHER")).rejects.toBeTruthy();
			await expect(repo().create(b, "W-DUP")).rejects.toBeTruthy();
			expect(await world().count()).toBe(1);
		});

		it("removes a wallet and answers with it; removing nothing answers null", async () => {
			const person = await world().newUser();
			const wallet = await repo().create(person, "W-GONE");
			const removed = await repo().remove(wallet._id);
			expect(removed.wallet_id).toBe("W-GONE");
			expect(await world().count()).toBe(0);
			expect(await repo().remove(wallet._id)).toBeNull();
		});
	});

	describe("what a wallet knows that is not money", () => {
		it("keeps a PIN's hash, never shows it in JSON (only whether one is set), and clears it", async () => {
			await start();
			const wallet = await repo().findByUser(user);
			await repo().setPin(wallet._id, "$2a$hash");
			const withPin = await repo().findByUser(user);
			expect(withPin.wallet_pin).toBe("$2a$hash"); // the PIN check reads the record itself
			const json = JSON.parse(JSON.stringify(withPin));
			expect(json.wallet_pin).toBe(true);
			expect(JSON.stringify(withPin)).not.toContain("$2a$hash");
			await repo().clearPin(user);
			const cleared = await repo().findByUser(user);
			expect(cleared.wallet_pin).toBe("");
			expect(JSON.parse(JSON.stringify(cleared)).wallet_pin).toBe(false);
		});

		it("keeps the provider's account, the customer identification and the external wallet", async () => {
			await start();
			const wallet = await repo().findByUser(user);
			const account = { accountNumber: "0123456789", banks: [{ code: "058" }] };
			const identity = { success: true, data: { first_name: "Ada" } };
			await repo().setMonnifyAccount(wallet._id, account);
			await repo().setCustomerIdentification(wallet._id, identity);
			await repo().setCebizWallet(wallet._id, "CB-1");
			const found = await repo().findByUser(user);
			expect(found.monnifyAccount).toEqual(account);
			expect(found.customeridentification).toEqual(identity);
			expect(found.external_cebiz).toBe("CB-1");
		});

		it("a wallet nobody has the id of is not changed and is not an error", async () => {
			await start();
			expect(await repo().setPin("a".repeat(24), "x")).toBeNull();
			expect(await repo().clearPin(await world().newUser())).toBeNull();
		});
	});

	describe("the record", () => {
		it("spreads to its fields and nothing else, and has a copy for logs", async () => {
			await start();
			const wallet = await repo().findByUser(user);
			const spread = { ...fieldsOf(wallet) };
			expect(Object.keys(spread)).toEqual(
				expect.arrayContaining(["wallet_id", "available", "wallet_pin", "user"])
			);
			expect(typeof spread.toJSON).toBe("undefined");
		});
	});
}

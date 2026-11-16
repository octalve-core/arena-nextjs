import { Pool } from "pg";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { walletRepository } from "../../src/server/repositories/wallet.repository";
import { claimPending, Insufficient, purchase } from "./purchase.pg";
import { walletRepositoryPg } from "./wallet.pg";
import {
	Insufficient as MongoInsufficient,
	purchaseMongoTx,
} from "./purchase.mongo-tx";
import TransactionModel from "../../src/server/models/transaction.model";
import WalletHistoryModel from "../../src/server/models/wallet-history.model";
import WalletModel from "../../src/server/models/wallet.model";

/**
 * The spike's evidence: the invariants the money flows rely on, on Postgres, and the same contention run against
 * the repository the app uses today (Mongo). Output is a table for docs/spikes/postgres.md.
 *
 *   docker run -d --name arena-pg-spike -e POSTGRES_PASSWORD=spike -p 127.0.0.1:55432:5432 postgres:18
 *   PG_URL=postgres://postgres:spike@127.0.0.1:55432/postgres MONGO_URL=mongodb://127.0.0.1:27018/arena_spike \
 *     pnpm exec tsx spikes/postgres/run.ts
 */
const PG_URL =
	process.env.PG_URL ?? "postgres://postgres:spike@127.0.0.1:55432/postgres";
const MONGO_URL =
	process.env.MONGO_URL ?? "mongodb://127.0.0.1:27018/arena_spike";

let mongoTxPerSec = 0;
let pgPurchasePerSec = 0;
const results: { check: string; expected: string; got: string; ok: boolean }[] =
	[];
const record = (check: string, expected: unknown, got: unknown) =>
	results.push({
		check,
		expected: String(expected),
		got: String(got),
		ok: String(expected) === String(got),
	});

const percentile = (xs: number[], p: number) =>
	[...xs].sort((a, b) => a - b)[
		Math.min(xs.length - 1, Math.floor(xs.length * p))
	];

async function main() {
	const pool = new Pool({ connectionString: PG_URL, max: 20 });
	await pool.query(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
	const wallets = walletRepositoryPg(pool);

	// 1. fifty people (or tabs) spend from the same 1,000 at the same moment, 100 each
	await wallets.create("u1", "W1");
	await wallets.credit("u1", "live", 1000);
	const spends = await Promise.all(
		Array.from({ length: 50 }, () => wallets.debit("u1", "live", 100))
	);
	record(
		"50 concurrent debits of 100 from 1,000: how many succeed",
		10,
		spends.filter(Boolean).length
	);
	record(
		"...and the balance left",
		"0.00",
		(await wallets.findByUser("u1")).available
	);

	// 2. two agents press "validate" on the same pending purchase, twenty times over
	const pendingTx = (
		await pool.query(
			"insert into transactions (user_id, item_id, amount, charged, status, code, properties) values ('u1','TN|A|1',100,true,false,400,$1) returning id",
			[{ resData: { code: 400 } }]
		)
	).rows[0].id;
	const claims = await Promise.all(
		Array.from({ length: 20 }, () => claimPending(pool, pendingTx))
	);
	record(
		"20 concurrent claims of one pending transaction: how many win",
		1,
		claims.filter(Boolean).length
	);

	// 3. a purchase that fails at each step leaves nothing behind
	await wallets.create("u2", "W2");
	await wallets.credit("u2", "live", 500);
	for (const failAfter of [1, 2, 3] as const) {
		await purchase(pool, {
			userId: "u2",
			amount: 100,
			commissionPercent: 2,
			failAfter,
		}).catch(() => undefined);
	}
	const w2 = await wallets.findByUser("u2");
	const residue = (
		await pool.query(
			"select (select count(*) from transactions where user_id='u2') t, (select count(*) from wallet_history where user_id='u2') h"
		)
	).rows[0];
	record(
		"3 purchases failing after the debit / transaction / history: balance",
		"500.00",
		w2.available
	);
	record("...commission earned", "0.00", w2.commission);
	record(
		"...transactions and histories left behind",
		"0/0",
		`${residue.t}/${residue.h}`
	);
	await purchase(pool, { userId: "u2", amount: 100, commissionPercent: 2 });
	const ok2 = await wallets.findByUser("u2");
	record(
		"a purchase that succeeds: balance / commission",
		"400.00/2.00",
		`${ok2.available}/${ok2.commission}`
	);
	await purchase(pool, {
		userId: "u2",
		amount: 9999,
		commissionPercent: 2,
	}).catch(e =>
		record(
			"a purchase above the balance is refused",
			"Insufficient",
			e instanceof Insufficient ? "Insufficient" : e.message
		)
	);

	// 4. commission keeps arriving while it is swept into the spendable balance: not a kobo is lost
	await wallets.create("u3", "W3");
	await wallets.add("u3", "live", "commission", 100);
	const ops = await Promise.all([
		...Array.from({ length: 30 }, () =>
			wallets.add("u3", "live", "commission", 1)
		),
		...Array.from({ length: 10 }, () =>
			wallets.sweepToAvailable("u3", "live", "commission")
		),
	]);
	const w3 = await wallets.findByUser("u3");
	record(
		"commission 100 + 30 x 1 arriving while swept 10 times: available + commission",
		"130.00",
		(Number(w3.available) + Number(w3.commission)).toFixed(2)
	);
	void ops;

	// 5. money is exact
	await wallets.create("u4", "W4");
	for (let i = 0; i < 10; i++)
		await wallets.add("u4", "live", "available", 0.1);
	record(
		"0.1 added ten times (numeric)",
		"1.00",
		(await wallets.findByUser("u4")).available
	);

	// ---- the same contention, both databases ---------------------------------------------------------------------
	const N = 2000;
	const CONCURRENCY = 20;
	const drive = async (debit: () => Promise<unknown>) => {
		const lat: number[] = [];
		let next = 0;
		const t0 = performance.now();
		await Promise.all(
			Array.from({ length: CONCURRENCY }, async () => {
				while (next++ < N) {
					const s = performance.now();
					await debit();
					lat.push(performance.now() - s);
				}
			})
		);
		const secs = (performance.now() - t0) / 1000;
		return {
			opsPerSec: Math.round(N / secs),
			p50: percentile(lat, 0.5),
			p99: percentile(lat, 0.99),
		};
	};

	await wallets.create("hot", "WH");
	await wallets.credit("hot", "live", 1_000_000);
	const pg = await drive(() => wallets.debit("hot", "live", 1));

	await mongoose.connect(MONGO_URL);
	await mongoose.connection.dropDatabase();
	const mongoU1 = new mongoose.Types.ObjectId();
	const mongoHot = new mongoose.Types.ObjectId();
	await walletRepository.create(mongoU1, "W1");
	await walletRepository.credit(mongoU1, "live", 1000);
	const mongoSpends = await Promise.all(
		Array.from({ length: 50 }, () =>
			walletRepository.debit(mongoU1, "live", 100)
		)
	);
	record(
		"50 concurrent debits of 100 from 1,000: how many succeed (Mongo, the app's repository)",
		10,
		mongoSpends.filter(Boolean).length
	);
	await walletRepository.create(mongoHot, "WH");
	await walletRepository.credit(mongoHot, "live", 1_000_000);
	const mongo = await drive(async () => {
		await walletRepository.debit(mongoHot, "live", 1);
	});
	const mongoLeft = (await walletRepository.findByUser(mongoHot))?.available;
	await mongoose.disconnect();

	record(
		"hot wallet, 2,000 debits of 1 at concurrency 20: balance left (Postgres)",
		"998000.00",
		(await wallets.findByUser("hot")).available
	);
	record("...(Mongo, the repository the app uses)", "998000", mongoLeft);

	// the same whole purchase on Postgres, one wallet, 20 at a time
	{
		const t1 = performance.now();
		const M = 400;
		let nextP = 0;
		await Promise.all(
			Array.from({ length: CONCURRENCY }, async () => {
				while (nextP++ < M)
					await purchase(pool, {
						userId: "hot",
						amount: 1,
						commissionPercent: 1,
					});
			})
		);
		pgPurchasePerSec = Math.round(M / ((performance.now() - t1) / 1000));
		record(
			"Postgres: 400 purchases of 1 at concurrency 20 on one wallet: balance left (from 998000)",
			"997600.00",
			(await wallets.findByUser("hot")).available
		);
	}

	// ---- MongoDB with transactions (a replica set) ---------------------------------------------------------------
	const MONGO_RS_URL = process.env.MONGO_RS_URL;
	if (MONGO_RS_URL) {
		await mongoose.connect(MONGO_RS_URL);
		await mongoose.connection.dropDatabase();
		await Promise.all([
			WalletModel.createCollection(),
			TransactionModel.createCollection(),
			WalletHistoryModel.createCollection(),
		]); // a transaction cannot create a collection
		const u = new mongoose.Types.ObjectId();
		await walletRepository.create(u, "WR");
		await walletRepository.credit(u, "live", 500);
		for (const failAfter of [1, 2, 3] as const)
			await purchaseMongoTx({
				userId: u,
				amount: 100,
				commissionPercent: 2,
				failAfter,
			}).catch(() => undefined);
		const w = await walletRepository.findByUser(u);
		record(
			"Mongo + transaction: 3 purchases failing after the debit / transaction / history: balance",
			"500",
			w?.available
		);
		record("...commission earned", "0", w?.commission);
		record(
			"...transactions and histories left behind",
			"0/0",
			`${await TransactionModel.countDocuments({ user: u })}/${await WalletHistoryModel.countDocuments({ user: u })}`
		);
		await purchaseMongoTx({ userId: u, amount: 100, commissionPercent: 2 });
		const w2 = await walletRepository.findByUser(u);
		record(
			"Mongo + transaction: a purchase that succeeds: balance / commission",
			"400/2",
			`${w2?.available}/${w2?.commission}`
		);
		await purchaseMongoTx({
			userId: u,
			amount: 9999,
			commissionPercent: 2,
		}).catch(e =>
			record(
				"Mongo + transaction: a purchase above the balance is refused",
				"Insufficient",
				e instanceof MongoInsufficient ? "Insufficient" : e.message
			)
		);
		const t0 = performance.now();
		const hot = new mongoose.Types.ObjectId();
		await walletRepository.create(hot, "WRH");
		await walletRepository.credit(hot, "live", 1_000_000);
		const M = 400;
		let nextM = 0;
		await Promise.all(
			Array.from({ length: CONCURRENCY }, async () => {
				while (nextM++ < M)
					await purchaseMongoTx({
						userId: hot,
						amount: 1,
						commissionPercent: 1,
					}).catch(() => undefined);
			})
		);
		const mongoTxLeft = (await walletRepository.findByUser(hot))?.available;
		record(
			"Mongo + transaction: 400 purchases of 1 at concurrency 20 on one wallet: balance left (write conflicts are retried by withTransaction)",
			"999600",
			mongoTxLeft
		);
		mongoTxPerSec = Math.round(M / ((performance.now() - t0) / 1000));
		await mongoose.disconnect();
	}

	console.log("\n| check | expected | got | |\n| --- | --- | --- | --- |");
	for (const r of results)
		console.log(
			`| ${r.check} | ${r.expected} | ${r.got} | ${r.ok ? "ok" : "FAIL"} |`
		);
	console.log(
		"\n| 2,000 single-row debits, 20 at a time | ops/s | p50 ms | p99 ms |\n| --- | --- | --- | --- |"
	);
	console.log(
		`| Postgres 18 | ${pg.opsPerSec} | ${pg.p50.toFixed(1)} | ${pg.p99.toFixed(1)} |`
	);
	console.log(
		`| Mongo 7 (standalone, the app's repository) | ${mongo.opsPerSec} | ${mongo.p50.toFixed(1)} | ${mongo.p99.toFixed(1)} |`
	);

	console.log(
		`| Postgres 18, a whole purchase as a transaction, 20 at a time on one wallet | ${pgPurchasePerSec} purchases/s | | |`
	);
	if (mongoTxPerSec)
		console.log(
			`| Mongo 7 replica set, a whole purchase as a transaction, 20 at a time on one wallet | ${mongoTxPerSec} purchases/s | | |`
		);
	await pool.end();
	if (results.some(r => !r.ok)) process.exit(1);
}

main().catch(error => {
	console.error(error);
	process.exit(1);
});

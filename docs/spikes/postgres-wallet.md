# Spike: the money core on Postgres

Branch `spike/postgres-wallet`. Nothing here is used by the app. Question (ADR 0003 and the open item "Postgres spike"): would Postgres make the money flows safer or simpler than MongoDB, and what would moving cost?

## What was built (`spikes/postgres/`)

- `schema.sql`: wallets (eight `numeric(18,2)` balances), transactions (provider answer as `jsonb`), wallet history.
- `wallet.pg.ts`: the wallet repository's operations on Postgres, same contract (returns the wallet after the change, or null when a guarded take cannot be made).
- `purchase.pg.ts`: a whole purchase (debit, transaction, history, commission) as ONE database transaction, and the claim of a pending transaction.
- `purchase.mongo-tx.ts`: the same purchase on MongoDB with a multi-document transaction (needs a replica set).
- `run.ts`: the checks and timings below. Run it with Postgres 18 and two Mongo 7 servers (one standalone, as the walkthrough uses; one single-node replica set).

## Correctness: every check passes on every option

| Check                                                                                    | Postgres 18            | Mongo today (conditional updates)                                                  | Mongo 7 + transactions |
| ---------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------- | ---------------------- |
| 50 concurrent debits of 100 from 1,000: exactly 10 succeed                               | ok                     | ok                                                                                 | n/a (same statement)   |
| 20 concurrent claims of one pending transaction: exactly 1 wins                          | ok                     | ok (the app's `changeIf`)                                                          | n/a                    |
| A purchase failing after the debit, the transaction or the history leaves nothing behind | ok (database rollback) | **not by the database**: the app's hand-written `rollBack` (`purchase.service.ts`) | ok (database rollback) |
| A purchase above the balance is refused                                                  | ok                     | ok                                                                                 | ok                     |
| Commission arriving while it is swept into the balance: no money lost                    | ok                     | ok (conditional update; sweep retries)                                             | n/a                    |
| 0.1 added ten times is exactly 1.00                                                      | ok (`numeric`)         | **no**: balances are doubles (`0.1 x 10` is 0.9999999999999999)                    | **no**                 |

So the single-document guarantees the app relies on (a guarded debit, a claim) already hold on Mongo, and ISS-0025 / ISS-0029 closed the bugs that mattered. What Mongo does not give today is **all-or-nothing across documents**: a purchase writes a wallet, a transaction, a history and a commission, and undoing a half-finished one is code (`rollBack`), which is where ISS-0029 point 2 (a rollback that charged twice) lived. Both Postgres and Mongo with transactions remove that code.

## Speed (laptop, Docker, 20 concurrent callers, three runs each, stable to ±10%)

| Measure                                                                     | Postgres 18 | Mongo 7             |
| --------------------------------------------------------------------------- | ----------- | ------------------- |
| 2,000 single-row debits (one wallet), ops/s                                 | ~920        | ~1,750 (standalone) |
| One whole purchase as a transaction, 20 at a time on ONE wallet, per second | ~390        | ~44 (replica set)   |

Single operations: Mongo is about twice as fast here. Whole purchases against one hot wallet: Postgres is about nine times faster, because Mongo transactions that touch the same document conflict and retry. This is the worst case (one reseller wallet driven by an API client at 20 concurrent calls); ordinary customers make one purchase at a time and do not meet it.

## What a move would touch

Counted in `src/server` today: 29 models; 18 files that call Mongoose directly (the repository layer covers the money flows only); about 350 direct model calls (`user.controller` 114, `wallet.controller` 94, `transactions.controller` 41, `notification.controller` 25); **44 aggregation pipelines**, 38 `populate` joins, 36 `$regex` searches, 46 schemaless (`Object`) fields, 58 ObjectId references, 65 id-format checks (`isMongoId`) that would change if ids stop being ObjectIds, and a query helper (`APIfeatures`) that builds Mongoose queries in 20 places.

Estimate (an estimate, not a measurement; one person, with tests):

| Scope                                                                                                                                                  | Rough effort                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Money core only: wallets, transactions, history, commission, pending claims, on Postgres behind the existing repositories, with the data copied across | 2 to 3 weeks                                                                                           |
| ... plus a decision on ids (keep ObjectId strings as text, or new uuids) and the user table those rows point at                                        | included, but it forces users too (see below)                                                          |
| Everything else (users, notifications, settings, education, keys, 44 aggregations, searches)                                                           | 8 to 12 more weeks                                                                                     |
| Mongo with transactions for the purchase flows instead                                                                                                 | 3 to 5 days (replica set, `withTransaction` in `chargeAndRecord`, the refund and confirm paths, tests) |

A money-only move is not self-contained: transactions and history reference users, and nearly every screen joins them. Running two databases means no foreign key between them and two things to back up and keep consistent; the alternative is moving users as well, which pulls in most of the 8 to 12 weeks.

## Recommendation

Do not migrate to Postgres now.

1. The invariants the money flows depend on already hold on Mongo; the bugs found were in code, and are fixed with tests.
2. The one real gap, all-or-nothing across documents, is closed more cheaply by running Mongo as a replica set and wrapping the purchase, refund, confirm and fail paths in `withTransaction` (days, not weeks, no data move). Keep the repository boundary so the choice stays open.
3. Revisit Postgres if one of these becomes true: exact decimal money is required for accounting (balances are doubles today; consider storing integer kobo in Mongo first, a smaller change), the reporting needs outgrow the 44 aggregations, or whole purchases against one wallet at API-client rates become common (the nine-times gap above).

Two things the owner may want regardless of database: store money as integer kobo or decimal (doubles drift), and add the `charged` flag to history rows so a refund is traceable.

## Caveats

One laptop, containers with default settings, no network between the app and the databases, a single hot wallet for the contention figures, small data. The correctness results do not depend on these; the timings are for ranking, not for capacity planning.

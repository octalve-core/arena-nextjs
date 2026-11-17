# 0014 — The money flows stay on MongoDB and gain transactions; Postgres is not adopted now

Status: Accepted, its decision to stay on MongoDB superseded by [ADR 0015](0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md) (2026-11-17); the transactions it introduced remain the interim and the specification for the PostgreSQL side
Decided by: project owner · Date: 2026-11-16
Recorded: 2026-11-16

## Context

The open item "Postgres spike" asked whether Postgres would make the wallet and transaction flows safer than MongoDB. The spike ([docs/spikes/postgres-wallet.md](../spikes/postgres-wallet.md)) rebuilt the wallet repository and a whole purchase on Postgres 18 and on Mongo 7 with transactions, and ran the same correctness and contention checks against the repository the app uses today.

## Decision

Keep MongoDB. Close the one gap the spike found, all-or-nothing across documents, by running Mongo as a replica set and wrapping the purchase, refund, confirm and fail paths in `withTransaction`, behind the existing repositories. Do not move data to Postgres now.

## Alternatives Considered

- **Postgres for the money core only:** best on contention (about nine times faster for purchases against one wallet) and exact `numeric` money, but transactions and history point at users, so two databases lose the foreign key and double the operations; 2 to 3 weeks for the core alone.
- **Postgres for everything:** removes the question, costs about 10 to 15 weeks (44 aggregations, 38 joins, 46 schemaless fields, 65 id checks) for guarantees Mongo can already give.
- **Leave the hand-written rollback:** works, passes the tests, but is the code where ISS-0029's double-refund lived.

## Consequences

- Mongo must run as a replica set (a standalone server refuses transactions); the walkthrough and local setups need it.
- Single-document operations stay as they are (already proven by the spike's concurrency checks).
- Whole purchases against one hot wallet are slower on Mongo transactions (about 44 a second against about 390 in the spike's worst case); acceptable for ordinary use, and the measurement to watch for API resellers.
- **Revisit if:** exact decimal money is required (balances are doubles; integer kobo in Mongo is the smaller step first), reporting outgrows the aggregation pipelines, or one wallet is driven at API-client rates.

## Implemented (2026-11-16)

`inTransaction(work)` in `src/server/lib/transaction.ts` runs the work as one MongoDB transaction; every repository adds the current session to its calls, so the services pass nothing around. These are now one unit of work each (their hand-written rollbacks are gone):

- every product purchase and a provider's refusal (`chargeAndRecord`), the agent's manual record, delete with refund, confirm, fail and the provider's late status change;
- manual top-up and deduction, transfers, the agent's decision on a held funding or transfer, and the bonus sweep;
- the upgrade fee, the airtime-to-cash payout and the referral bonus.

- the four provider webhooks (`funding.service.ts`, [ISS-0041](../issues/ISS-0041-a-payment-the-provider-reported-twice-could-be-credited-twice.md)), with a unique key per provider reference.

- the app's own card-payment verification (`fundWallet`, `updateWalletFunding`, `fundWalletFlutterwave`), with the same key as the webhooks.\n\nNot moved: the agent's bonus to many people (below), and nothing else writes a balance outside a unit of work. (`fundWalletMonnify` credits nothing; `withdrawToExternalAccount` pays out of the agent's own Paystack balance.) The agent's bonus to many people stays hand-undone: it can touch every wallet on the site.

## Enforced by

`tests/integration/unit-of-work.test.ts` against a real replica set: a failure injected after each step leaves no record and an unchanged balance, and requests at the same moment move money once. Unit tests replace `inTransaction` with an emulation (`tests/unit/helpers/unit-of-work.ts`). With a standalone MongoDB the money paths refuse to run, loudly (`TransactionsUnavailable`).

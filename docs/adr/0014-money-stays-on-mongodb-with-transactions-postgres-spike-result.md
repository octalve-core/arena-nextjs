# 0014 — The money flows stay on MongoDB and gain transactions; Postgres is not adopted now

Status: Proposed
Decided by: pending owner review · Date: —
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

## Enforced by

Review only until the transactional purchase exists; then `tests/unit` failure-injection tests (a purchase failing after each step leaves no record and an unchanged balance), as the spike's `run.ts` does.

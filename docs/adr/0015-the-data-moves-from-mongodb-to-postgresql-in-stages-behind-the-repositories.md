# 0015 — The data moves from MongoDB to PostgreSQL, in stages, behind the repositories

Status: Accepted
Decided by: project owner · Date: 2026-11-17
Recorded: 2026-11-17

## Context

[ADR 0014](0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md) (2026-11-16) accepted the spike's recommendation to stay on MongoDB and make money changes transactions. The next day the owner chose to move the application's data to PostgreSQL, and chose the whole move over a money-only one. The spike's measurements ([docs/spikes/postgres-wallet.md](../spikes/postgres-wallet.md)) are the cost basis: 29 models, about 315 direct Mongoose calls in 26 files outside the repositories, 44 aggregation pipelines (21 in `transactions.controller`, 23 in `wallet.controller`), 38 `populate` joins, and about 46 schemaless fields; one person with tests, 10 to 15 weeks.

## Decision

Move **all** data to PostgreSQL, module by module, behind `src/server/repositories/`, and switch MongoDB off at the end. Until each flow has moved, the ADR 0014 transactions stay in place and MongoDB (as a replica set) stays a production requirement.

The plan, its stages and its gates are in [docs/postgres-migration.md](../postgres-migration.md). The rules that hold for every stage (proposed defaults: the owner can change one before the stage that needs it starts):

1. **Repositories first.** Every direct use of a Mongoose model outside `src/server/repositories/` moves behind a repository, with tests, before any table is written. This step is database-neutral and is worth doing whichever database runs.
2. **One contract, two implementations.** Each repository has a contract test that runs against the MongoDB and the PostgreSQL implementation. A module switches only when its PostgreSQL implementation passes the same tests.
3. **Ids stay 24-character text** (`text` primary keys, one `newId()` helper for new rows), so tokens, API keys, links and the client's id checks keep working, and a reference between a moved and an unmoved module is just a string.
4. **Money is `numeric(14,2)`**, summed in the database; repositories return numbers rounded to two places. (Doubles drift: `0.1 x 10` is 0.9999999999999999.)
5. **Provider payloads and other schemaless fields are `jsonb`.**
6. **Aggregation pipelines become SQL in repositories; `populate` becomes joins; `$regex` search becomes `ILIKE`** (with `pg_trgm` if it is slow).
7. **Migrations are SQL files in git**, applied by a migration tool; typed query layer: Drizzle ORM with drizzle-kit on PostgreSQL 18 (proposed; confirmed at the start of the foundation stage).
8. **Data moves by an idempotent copy script per module** that verifies row counts, balance sums and a sample of rows, is rehearsed on a copy of production, and is run again at cutover (stop writes, final copy, switch, keep MongoDB read-only for an agreed period as the way back).
9. **The money guarantees carry over**: `inTransaction` becomes a PostgreSQL transaction (row locks where a balance is read then changed), conditional-update claims become `UPDATE ... WHERE ... RETURNING`, and the funding key becomes a unique constraint.

## Alternatives Considered

- **Money core only on PostgreSQL** (2 to 3 weeks): rejected by the owner; it leaves two databases for good, and money loses its link to the user records.
- **Stay on MongoDB with transactions** ([ADR 0014](0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md)): built and merged; it is the interim until the money flows move.

## Consequences

- Two databases run during the migration, and every deployment needs both (MongoDB as a replica set) until the last stage.
- The estimate is the spike's, not a measurement. **Gate after the money-and-users stage:** if it cost more than half again its estimate, stop and decide again between finishing and a money-only end state.
- `ADR 0014`'s decision to stay is replaced; its implemented part (transactions, the funding key, the integration tests) is the interim and the specification the PostgreSQL implementation must meet.
- Mongoose 6, `mongoose-slug-updater` and `mongoose-autopopulate` ([ADR 0003](0003-mongoose-6-and-express-validator-6-are-kept-for-now.md)) go away with the last stage, so they are not upgraded.
- **Revisit if:** the gate above fails, or a managed PostgreSQL is not available where the app is hosted.

## Questions the owner still has to answer (none blocks the first two stages)

1. Where production PostgreSQL runs (managed or self-hosted).
2. How long MongoDB stays read-only after cutover (the way back).
3. How much downtime the cutover may take (this sets whether a final-copy window is enough, or the copy must run continuously).
4. Confirm the query layer (Drizzle) before the foundation stage.

## Enforced by

From the repositories stage: a unit test, like `tests/unit/wallet-boundary.test.ts` but for every model, that fails when code outside `src/server/repositories/` imports a model (its allow-list only shrinks). From the foundation stage: the contract tests against both databases, and a PostgreSQL service in CI.

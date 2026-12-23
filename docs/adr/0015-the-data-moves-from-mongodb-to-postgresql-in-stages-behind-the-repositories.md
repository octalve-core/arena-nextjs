# 0015 — The data moves from MongoDB to PostgreSQL, in stages, behind the repositories

Status: Accepted · Implemented 2026-11-26 (stages 1 to 6; the cost gate passed: about 9 days against an estimate of 3 to 4 weeks for stage 3)
Decided by: project owner · Date: 2026-11-17
Recorded: 2026-11-17

## Context

[ADR 0014](0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md) (2026-11-16) accepted the spike's recommendation to stay on MongoDB and make money changes transactions. The next day the owner chose to move the application's data to PostgreSQL, and chose the whole move over a money-only one. The spike's measurements ([docs/spikes/postgres-wallet.md](../spikes/postgres-wallet.md)) are the cost basis: 29 models, about 315 direct Mongoose calls in 26 files outside the repositories, 44 aggregation pipelines (21 in `transactions.controller`, 23 in `wallet.controller`), 38 `populate` joins, and about 46 schemaless fields; one person with tests, 10 to 15 weeks (that figure included copying data and a cutover; see below).

Two facts from the owner, 2026-11-17, shape the plan: the application **is not in production and has no production data**, and production PostgreSQL will be **Neon** (managed, with a connection pooler).

## Decision

Move **all** data to PostgreSQL, module by module, behind `src/server/repositories/`, and switch MongoDB off at the end. Until each flow has moved, the ADR 0014 transactions stay in place and MongoDB (as a replica set) stays a requirement for development, tests and CI.

The plan, its stages and its gates are in [docs/postgres-migration.md](../postgres-migration.md). The rules that hold for every stage (proposed defaults: the owner can change one before the stage that needs it starts):

1. **Repositories first.** Every direct use of a Mongoose model outside `src/server/repositories/` moves behind a repository, with tests, before any table is written. This step is database-neutral and is worth doing whichever database runs.
2. **The tests are the contract.** A repository's tests run against the database it uses. When a repository moves, its tests move with it and must pass unchanged (the ADR 0014 integration tests are the specification); no second implementation is kept alive.
3. **Ids stay 24-character text** (`text` primary keys, one `newId()` helper for new rows). Not for old data (there is none) but because the API's contract is 24-character ids (the validators and the client check for them in dozens of places), and because a reference between a moved and an unmoved module is then just a string while both databases are in use. Revisit once MongoDB is gone.
4. **Money is `numeric(14,2)`**, summed in the database; repositories return numbers rounded to two places. (Doubles drift: `0.1 x 10` is 0.9999999999999999.)
5. **Provider payloads and other schemaless fields are `jsonb`.**
6. **Aggregation pipelines become SQL in repositories; `populate` becomes joins; `$regex` search becomes `ILIKE`** (with `pg_trgm` if it is slow).
7. **Migrations are files in git**, applied by the query layer's migration tool, on PostgreSQL 18 (Neon runs a current version). The query layer is **Prisma** (owner, 2026-11-17, on my recommendation; Drizzle was the alternative). The comparison is in [postgres-migration.md](../postgres-migration.md#the-query-layer-prisma). Prisma stays confined to `src/server/repositories/`; money claims, row locks and the aggregations are raw SQL (`$queryRaw`) written inside its transactions.
8. **No data is migrated.** There is no production data; development and the walkthrough start from an empty database and the seed script. A copy script is written only if that stops being true before the last stage.
9. **The money guarantees carry over**: `inTransaction` becomes a PostgreSQL transaction (row locks where a balance is read then changed), conditional-update claims become `UPDATE ... WHERE ... RETURNING`, and the funding key becomes a unique constraint.
10. **Neon, wired as the owner's AlEemaan project does** (`src/lib/db.ts`, `db-url.ts`, `tests/support/env.ts` there): two connection strings, `DATABASE_URL` (direct: migrations, the CLI, scripts) and `DATABASE_URL_POOLED` (the pooler's address, used by the running app); one validating module that fails closed and never prints an address (a pooled address that names another database than the direct one is an error, not a guess); one client per process, kept across hot reloads; generous transaction time limits, because a query is a network hop away and a Neon compute can be asleep; and tests that run only against `TEST_DATABASE_URL`, whose database name must end in `_test`, with the pooled address blanked so a hosted database can never be reached by a test. The pooler works in transaction mode, so nothing may rely on a session: advisory locks are transaction-scoped, no session `SET`, and row locks are taken only inside a transaction.

## Alternatives Considered

- **Money core only on PostgreSQL** (2 to 3 weeks): rejected by the owner; it leaves two databases for good, and money loses its link to the user records.
- **Stay on MongoDB with transactions** ([ADR 0014](0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md)): built and merged; it is the interim until the money flows move.

## Consequences

- Two databases run in development, tests and CI during the migration (MongoDB as a replica set) until the last stage. Nothing is deployed that depends on either.
- With no production data, the spike's data copy, rehearsal, cutover window and way-back period are gone, and so is the question of downtime. I would now put the work at about 8 to 13 weeks: an estimate, not a measurement. **Gate after the money-and-users stage:** if it cost more than half again its estimate, stop and decide again between finishing and a money-only end state.
- `ADR 0014`'s decision to stay is replaced; its implemented part (transactions, the funding key, the integration tests) is the interim and the specification the PostgreSQL implementation must meet.
- Mongoose 6, `mongoose-slug-updater` and `mongoose-autopopulate` ([ADR 0003](0003-mongoose-6-and-express-validator-6-are-kept-for-now.md)) go away with the last stage, so they are not upgraded.
- **Revisit if:** the gate above fails.

## Questions

1. Where production PostgreSQL runs: **Neon** (owner, 2026-11-17).
2. How long MongoDB stays read-only after cutover: **not needed**, there is no production and no cutover.
3. How much downtime the cutover may take: **not applicable**, for the same reason.
4. The query layer: **Prisma** (owner, 2026-11-17).

## Enforced by

From the repositories stage: a unit test, like `tests/unit/wallet-boundary.test.ts` but for every model, that fails when code outside `src/server/repositories/` imports a model (its allow-list only shrinks). From the foundation stage: a PostgreSQL service in CI, the connection-string module's unit tests (a hosted address cannot be reached by a test), and each moved repository's tests running unchanged on PostgreSQL.

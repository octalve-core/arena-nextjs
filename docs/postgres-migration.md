# Moving the data from MongoDB to PostgreSQL

Decision: [ADR 0015](adr/0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md) (owner, 2026-11-17). Evidence and measurements: [spikes/postgres-wallet.md](spikes/postgres-wallet.md). This page is the plan and the checklist; update the status column as stages finish.

Two facts from the owner shape it: the application **is not in production and has no production data**, and production PostgreSQL will be **Neon**. The first removes the data copy, the cutover window, the way-back period and every question of downtime. The second sets how the database is wired (below).

## Where we start (counted 2026-11-17)

- 29 Mongoose models. Repositories exist for 14 of them plus three added in stage 1, and cover the money flows (`src/server/repositories/`).
- About 315 direct model calls outside the repositories, in 26 files. The biggest: `user.controller` 107, `wallet.controller` 84, `transactions.controller` 39, `notification.controller` 22, `wallet.service` 17, `keys.controller` 15, `airtime-converter.controller` 14, `education.controller` 11, `data.controller` 8, `upgrade.controller` 7. `tests/unit/model-boundary.test.ts` lists exactly which files and models are left.
- 44 aggregation pipelines: 21 in `transactions.controller`, 23 in `wallet.controller`. These are the dashboards, statistics and reports.
- 38 `populate` joins, about 46 schemaless fields (`Object`/`Mixed`: provider payloads, device properties), 8 models using `mongoose-autopopulate` or `mongoose-slug-updater`.
- Every money change is already one MongoDB transaction ([ADR 0014](adr/0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md), ISS-0040, ISS-0041): the behaviour the PostgreSQL side must reproduce, with the same integration tests.

## Stages

Effort is an estimate for one person with tests. The spike said 10 to 15 weeks, which included copying data and a cutover; without those I would say about 8 to 13.

| #   | Stage                              | What is done at the end                                                                                                                                                                                                        | Effort    | Status      |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ----------- |
| 0   | Decision and plan                  | ADR 0015, this page                                                                                                                                                                                                            | done      | Done        |
| 1   | **Repositories everywhere**        | No code outside `src/server/repositories/` touches a model; the boundary test's list of work left is empty. Database-neutral: behaviour does not change, tests are added as each file moves. Done so far: the auth middleware. | 2-3 weeks | In progress |
| 2   | **PostgreSQL foundation**          | The Neon-style wiring (below); PostgreSQL 18 in compose and CI; the query layer's schema for all 29 models (ids as text, money numeric, payloads jsonb); `newId()`; the ADR 0014 money tests runnable against PostgreSQL       | 1 week    | Not started |
| 3   | **Users, auth and the money core** | Users, login tokens, wallets, wallet history, transactions, pending histories, funding keys on PostgreSQL behind the same repositories; `inTransaction` has a PostgreSQL implementation. **Gate: review cost vs estimate.**    | 3-4 weeks | Not started |
| 4   | **Everything that reports**        | Notifications, bonuses, referrals, reports, statistics: the 44 aggregations rewritten as SQL, with tests that fix their results on a known data set                                                                            | 2-3 weeks | Not started |
| 5   | **The rest**                       | Settings, use case, education, API keys, FAQs, contacts, content, webhooks, activity, idempotency keys, setup lock                                                                                                             | 1 week    | Not started |
| 6   | **Switch and clean-up**            | The app connects to PostgreSQL only; the Mongoose models, the dependencies and the replica-set requirement (compose, CI, docs) are deleted; the walkthrough is green from an empty PostgreSQL database                         | 0.5 week  | Not started |

### Stage 1 order (biggest risk and most shared code first)

1. ~~`middleware/auth`~~ (done: api-key, jwt-token and login-attempt repositories; user lookups for a session and for login; 21 integration tests).
2. The user module (`user.controller`, 107 calls, 26 handlers): in slices (login and session, register, profile, bank accounts, admin lists, reset and delete).
3. `wallet.controller` and `transactions.controller` (the aggregations stay as repository methods that still run MongoDB pipelines; they are rewritten in stage 4).
4. `notification`, `keys`, `airtime-converter`, `education`, `data`, `upgrade`.
5. The small ones: `usecase`, `settings`, `faqs`, `setup`, `feedback`, `idempotency`, `direct`.

Each slice: write the repository methods, point the controller at them, add integration tests that run the real code against MongoDB (mutation-checked), run `pnpm check`; the full walkthrough runs at the end of each group.

## How the database is wired (Neon)

Modelled on the owner's AlEemaan project (`src/lib/db.ts`, `db-url.ts`, `tests/support/env.ts`).

- **Two connection strings.** `DATABASE_URL` is the direct address: migrations, the CLI and scripts use it. `DATABASE_URL_POOLED` is Neon's pooler address (the `-pooler` host): the running app uses it when it is set, so serverless instances share the database's connections. The pooler is in transaction mode and cannot hold the session lock a migration takes, so migrations never see the pooled address.
- **One module reads them** (`src/server/lib/db-url.ts`) and **fails closed**: the pooled address must be a `postgresql://` address and must name the same database as the direct one (a pooled address left over from another environment would send the app to a different database from the one that was migrated, and show only as strange data). Messages name variables and never repeat a value (an address holds a password).
- **One client per process**, kept on `globalThis` so a hot reload does not open a new one (as `src/server/lib/db.ts` already does for MongoDB).
- **Generous time limits** on transactions and on connecting: a query is a network hop away, and a Neon compute that has been idle takes a moment to wake. The AlEemaan project found Prisma's 5-second default too short and set 15 s to wait and 60 s to run.
- **Nothing relies on a session**, because of the pooler: advisory locks are transaction-scoped (`pg_advisory_xact_lock`), no session `SET`, and row locks (`SELECT ... FOR UPDATE`) are taken only inside a transaction (which pins one connection for its length, so they are safe).
- **Tests never reach a hosted database.** Tests run only against `TEST_DATABASE_URL`, whose database name must end in `_test` (a name without it is an error, not a guess), and the pooled address is set to the empty string for every test process and every server under test. Today's integration tests create and drop a database named `arena_it_*` on a local server; the PostgreSQL ones follow the same rule.
- **Neon branches** are a cheap copy of a database: useful for a shared development database, for CI and for trying a destructive change. They are not needed for a migration of data, because there is none.

## The query layer: Prisma

**Decided: Prisma** (owner, 2026-11-17, on my recommendation). Either would have sat **only inside the repositories**, so the choice is confined and can be reversed one repository at a time. I proposed Drizzle first, before I knew the owner already runs Prisma on Neon in AlEemaan; knowing that, I recommended Prisma. The comparison, for this application, is kept as the reasoning:

| Concern                                                                                                    | Prisma                                                                                                         | Drizzle                                                            |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Already used and working with Neon by the owner (pooled/direct URLs, transaction time limits, test safety) | **Yes**: the wiring above is copied from it                                                                    | No: a second stack to learn and maintain                           |
| Replacing 38 `populate` joins                                                                              | **`include` maps onto it directly**                                                                            | Joins written by hand, or its relational query API                 |
| Plain create, read, update (most of the 315 calls)                                                         | **Strongest typing and least code**                                                                            | Good, a little more code                                           |
| Conditional claims that need the row as it was (`UPDATE ... WHERE state = ... RETURNING`)                  | Raw SQL (`$queryRaw`); `updateMany` gives only a count                                                         | **Native** (`.returning()`)                                        |
| Guarded debit that returns the new balance                                                                 | Raw SQL, or `updateMany` then a read inside a locked transaction                                               | **Native**                                                         |
| Row locks (`FOR UPDATE`)                                                                                   | Raw SQL only                                                                                                   | **Native** (`.for("update")`)                                      |
| The 44 aggregations (group, sum, date buckets, joins)                                                      | Mostly `$queryRaw`; `groupBy` is too limited                                                                   | **SQL-shaped and typed**                                           |
| Exact money (`numeric`)                                                                                    | Returns a decimal object: convert at the repository edge                                                       | Returns a string or number: convert at the repository edge         |
| JSON payloads (`jsonb`), text primary keys                                                                 | Both supported                                                                                                 | Both supported                                                     |
| Weight, tooling                                                                                            | A generation step and a heavier client; Prisma Studio and a readable schema file; migrations generated from it | Light; migrations from `drizzle-kit`; no studio of Prisma's polish |
| Unique-violation handling (the funding key)                                                                | Error code `P2002`                                                                                             | The driver's `23505`                                               |

Reading it: the **money code and the aggregations** (a few repositories, the part where mistakes cost money) favour Drizzle, because they are SQL that wants to be typed; with Prisma they are raw SQL written carefully and typed by hand. **Everything else**, and most of the 315 calls, favours Prisma, along with consistency with a stack the owner runs and has already tuned for Neon. The money repositories are few and already have tests that pin their behaviour (ADR 0014), so raw SQL there is a manageable cost; if it turned out not to be, those repositories could move to Drizzle without touching any caller.

What that means in practice: the money repositories (wallet, transaction, wallet history, pending history, funding) and the report queries use `$queryRaw` / `$executeRaw` inside `prisma.$transaction`, with typed result shapes written by hand and covered by the ADR 0014 integration tests moved to PostgreSQL; everything else uses the generated client and `include`.

## Rules that hold in every stage

See the ADR. In short: ids stay 24-character text, money is `numeric(14,2)`, payloads are `jsonb`, migrations are files in git, the tests of a repository move with it and pass unchanged, nothing relies on a database session.

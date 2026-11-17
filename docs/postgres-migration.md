# Moving the data from MongoDB to PostgreSQL

Decision: [ADR 0015](adr/0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md) (owner, 2026-11-17). Evidence and measurements: [spikes/postgres-wallet.md](spikes/postgres-wallet.md). This page is the plan and the checklist; update the status column as stages finish.

## Where we start (counted 2026-11-17)

- 29 Mongoose models. Repositories exist for 14 of them, and cover the money flows (`src/server/repositories/`).
- About 315 direct model calls outside the repositories, in 26 files. The biggest: `user.controller` 107, `wallet.controller` 84, `transactions.controller` 39, `notification.controller` 22, `wallet.service` 17, `keys.controller` 15, `airtime-converter.controller` 14, `education.controller` 11, `data.controller` 8, `upgrade.controller` 7, `middleware/auth` 7.
- 44 aggregation pipelines: 21 in `transactions.controller`, 23 in `wallet.controller`. These are the dashboards, statistics and reports.
- 38 `populate` joins, about 46 schemaless fields (`Object`/`Mixed`: provider payloads, device properties), 8 models using `mongoose-autopopulate` or `mongoose-slug-updater`.
- Every money change is already one MongoDB transaction ([ADR 0014](adr/0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md), ISS-0040, ISS-0041): the behaviour the PostgreSQL side must reproduce, with the same integration tests.

## Stages

Effort is the spike's estimate for one person with tests; ranges add up to the 10 to 15 weeks of the spike, with the rest as buffer.

| #   | Stage                              | What is done at the end                                                                                                                                                                                                                                | Effort    | Status      |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ----------- |
| 0   | Decision and plan                  | ADR 0015, this page                                                                                                                                                                                                                                    | done      | Done        |
| 1   | **Repositories everywhere**        | No code outside `src/server/repositories/` touches a model; a boundary test enforces it (allow-list shrinks to empty). Database-neutral: behaviour does not change, tests are added as each file moves. Order below.                                   | 2-3 weeks | Not started |
| 2   | **PostgreSQL foundation**          | PostgreSQL 18 in compose and CI; migration tool; schema for all 29 models (ids as text, money numeric, payloads jsonb); `newId()`; a contract-test harness that runs one test file against both implementations; the spike's money tests ported to it  | 1 week    | Not started |
| 3   | **Users, auth and the money core** | Users, login tokens, wallets, wallet history, transactions, pending histories, funding keys on PostgreSQL behind the same repositories; `inTransaction` has a PostgreSQL implementation; copy script and rehearsal. **Gate: review cost vs estimate.** | 3-4 weeks | Not started |
| 4   | **Everything that reports**        | Notifications, bonuses, referrals, reports, statistics: the 44 aggregations rewritten as SQL with tests that compare the results with the MongoDB ones on the same data                                                                                | 2-3 weeks | Not started |
| 5   | **The rest**                       | Settings, use case, education, API keys, FAQs, contacts, content, webhooks, activity, idempotency keys, setup lock                                                                                                                                     | 1 week    | Not started |
| 6   | **Cutover and clean-up**           | Rehearsal on a copy of production, the cutover, MongoDB read-only for the agreed period, then Mongoose and the replica-set requirement removed                                                                                                         | 1 week    | Not started |

### Stage 1 order (biggest risk and most shared code first)

1. `middleware/auth` and the user module: everything depends on finding a user.
2. `wallet.controller` and `transactions.controller` (the aggregations stay as repository methods that still run MongoDB pipelines; they are rewritten in stage 4).
3. `notification`, `keys`, `airtime-converter`, `education`, `data`, `upgrade`.
4. The small ones: `usecase`, `settings`, `faqs`, `setup`, `feedback`, `idempotency`, `direct`.

Each file's move: write the repository methods, point the controller at them, add or update tests (mutation-checked), run `pnpm check`; the full walkthrough runs at the end of each group.

## Rules that hold in every stage

See the ADR. In short: ids stay 24-character text, money is `numeric(14,2)`, payloads are `jsonb`, migrations are SQL in git, one contract test serves both databases, the copy script is idempotent and verifies itself.

## Cutover outline (stage 6)

1. Rehearse on a copy of production data until the verification passes and the walkthrough is green against PostgreSQL.
2. Announce the window; stop writes (maintenance page for the app, webhooks answered `503` so providers retry).
3. Final copy; verify row counts, balance sums per wallet, and a sample of rows; compare.
4. Switch the connection settings; run the smoke checks; reopen.
5. MongoDB stays up read-only for the agreed period; after it, remove the Mongoose code and the replica-set requirement.

The point of answering `503` rather than `200` during the window is that the providers redeliver an event they were not acknowledged for, and the funding key (`<provider>:<reference>`) makes a redelivery harmless. Each provider's retry policy (how many attempts, over how long) is to be confirmed from its documentation before the rehearsal; a window longer than that policy needs a re-query of missed payments instead.

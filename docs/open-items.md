# Open items

What is **not** done or **not** verified, most important first. Defects inherited from the legacy code are in [issues/](issues/README.md) and are not repeated here.

## Decided next steps (owner, 2026-11-15)

In this order. Each links to the ADR that records the decision.

1. ~~**Fix the open issue register** (ISS-0001 to ISS-0015)~~ **Done** (also ISS-0022 to ISS-0024), each with tests that fail when the fix is undone ([ADR 0007](adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)).
2. **Separate services from controllers**, module by module with tests; shared logic in `src/server/services/`, all database access behind `src/server/repositories/` ([ADR 0006](adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)). **Money flows done** ([task 0009](tasks/0009-services-and-repositories-money-flows.md)): every purchase, the wallet module, the agent's transaction tools, the upgrade fee and the airtime-to-cash payout run through services and `walletRepository`, which closes [ISS-0025](issues/ISS-0025-wallet-balance-updates-are-read-then-write.md) (a guard test keeps it closed). **Still to move**, none of them touch a balance: the rest of `user.controller` (registration, login, profile, reset), the reads and non-money writes left in `wallet.controller` and `transactions.controller`, `education`, `notification`, `keys`, `feedback`, `data` (plan CRUD), `direct`, and the airtime-to-cash decline and settings.
3. **Postgres spike** on wallet transactions once the repository boundary exists; decide with evidence. Mongoose 8 / express-validator 7 happen at that boundary ([ADR 0003](adr/0003-mongoose-6-and-express-validator-6-are-kept-for-now.md)).
4. **Finish the full walkthrough** to one green run (`pnpm walkthrough`): remaining journey for the user role, guest pages, actions and modals, and the label/heading accessibility findings. It is also the regression check for the older React-19 libraries on each promotion ([ADR 0010](adr/0010-react-19-is-the-runtime.md)).
5. **Native route handlers**, low-risk modules first (faqs, notification, feedback), after services and contract tests exist ([ADR 0002](adr/0002-express-compatible-adapter-keeps-the-controllers-unchanged.md)).
6. **Remove the `REACT_APP_*` fallback** once the legacy deployments have migrated; the build already warns ([ADR 0008](adr/0008-environment-variables-next-public-with-react-app-fallback.md)).

## Owner decisions, 2026-11-16 (to do, in this order)

The final walkthrough is green with every required row ticked (181 of 181). These came out of it; each is also in `tests/walkthrough/findings-ledger.json`.

1. ~~**Pending purchases (WT-020, ISS-0029):** store a pending provider answer as pending and charge once; confirm and the callback change state only.~~ **Done** ([ISS-0036](issues/ISS-0036-pending-purchases-were-called-successful-and-charged-again.md)).
2. ~~**Rate limit (WT-017)**~~ **Done** ([ISS-0038](issues/ISS-0038-the-rate-limit-counted-by-address-so-people-sharing-one-were-locked-out.md)).
3. ~~**Agent is an administrator everywhere (WT-032)**~~ **Done** ([ISS-0037](issues/ISS-0037-the-first-agent-is-not-an-administrator-so-agent-checks-disagree.md)).
4. ~~**Entry points for every unreachable page (WT-028)**~~ **Done** ([ISS-0039](issues/ISS-0039-unreachable-pages-stubs-and-an-education-product-with-no-way-in.md)): Education linked, four stubs deleted; recharge cards stay provider-gated; the endpoints nothing calls stay in `not-demonstrable.json`.
5. ~~**Postgres spike**~~ **Done and decided** ([report](spikes/postgres-wallet.md), [ADR 0014](adr/0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md), Accepted): stay on MongoDB as a replica set; the money paths are units of work ([ISS-0040](issues/ISS-0040-money-changes-were-undone-by-hand-and-could-be-left-half-done.md)). Every money path is now a unit of work, including the provider webhooks and the app's card-payment verification ([ISS-0041](issues/ISS-0041-a-payment-the-provider-reported-twice-could-be-credited-twice.md)); the one exception is the agent's bonus to many people. Left: integer kobo for exact money.
6. **Move the data to PostgreSQL, in stages** ([ADR 0015](adr/0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md), owner 2026-11-17; plan and stage list in [postgres-migration.md](postgres-migration.md)). **Done 2026-11-26** (stages 1 to 6: the whole application is on PostgreSQL, Mongoose and MongoDB are gone; the cost gate passed). Answered by the owner: production is Neon; there is no production, so no cutover, downtime or way-back period. Query layer decided: Prisma (owner, 2026-11-17).

## Test coverage (biggest gap)

- **No automated tests for business logic.** ~22k lines of server code (wallet, transactions, provider calls, webhooks) are covered only indirectly by the adapter tests and the login/page-tour e2e. Purchases and payment callbacks need provider sandboxes or recorded fixtures. Until then, treat every change in `src/server/modules/*` as unverified.
- The e2e walkthrough renders every portal/agent page but does not assert on their data or exercise forms beyond login.
- ~~The CI workflow has not run on GitHub~~ It runs on every pull request (typecheck, lint, format, unit and integration tests against PostgreSQL, the production-build browser run, the PostgreSQL suite).

## Types and lint

- TypeScript `strict` is **off** (`tsconfig.json`). `any` is pervasive; 8 `@ts-expect-error typing debt` markers remain where types did not line up (`grep -rn "typing debt" src`). Tighten incrementally: per-folder `strict`, then `noImplicitAny`.
- No `@ts-expect-error LEGACY BUG` markers remain: the register (ISS-0001 to ISS-0015) is fixed, plus ISS-0018 to ISS-0024 found along the way.
- ESLint: 0 errors, 85 warnings (`@typescript-eslint/no-unused-vars` 35, `no-redeclare` 32). Purely stylistic legacy rules (`prefer-const`, `no-var`) are switched off in `eslint.config.mjs`.
- Client files keep the legacy mixed naming (PascalCase and kebab-case).

## Rendering

- Only `/` is server-rendered, and only for `DataArena` / `Spike Mobile` deployments (`NEXT_PUBLIC_AGENT_NAME` / `NEXT_PUBLIC_PROVIDER_NAME`). Other deployments' landing (`guest/home`) is still client-rendered.
- `reactStrictMode` is **off** on purpose: the legacy effects are not idempotent (double invocation would fire auth/payment requests twice in development). Turning it on needs an effect audit.
- `DataProvider` calls `useSelector(state => state)`, so the whole tree re-renders on any store change, and React-Redux logs a dev warning. Selecting per slice is a safe, contained improvement.
- Content-Security-Policy is in **report-only** mode with the three payment providers' hosts allow-listed ([DEPLOYMENT.md](DEPLOYMENT.md#content-security-policy)). Left: use each widget with real money once, read the `csp.violation` log lines, then build with `CSP_MODE=enforce`. The report endpoint is public and logs one line per report; it has no rate limit of its own.

## Dependencies on the watch-list

`pnpm audit --prod` is clean, but several packages predate React 19 or are unmaintained:

| Package                                                                       | Concern                                                                                                                                |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `mongoose@6`, `mongoose-slug-updater`, `mongoose-autopopulate`                | Mongoose 6 is end-of-life; upgrade needs the tests above ([ADR 0003](adr/0003-mongoose-6-and-express-validator-6-are-kept-for-now.md)) |
| `express-validator@6`                                                         | v7 renames `param` to `path`, breaking the UI's error display                                                                          |
| `react-redux@8`, `redux@4`, `redux-thunk@2`                                   | Work on React 19; v9/v5 are the supported line                                                                                         |
| `reactstrap@9.2.3`, `react-transition-group`                                  | Modal paths exercised by e2e work; other components untested on React 19                                                               |
| `react18-otp-input`                                                           | Package marked unsupported; replace                                                                                                    |
| `recharts@2`, `react-calendar@4`, `react-paginate@8`                          | Dashboard widgets; rendered by the page tours, interactions untested                                                                   |
| `flutterwave-node-v3`, `flutterwave-react-v3`, `monnify-js`, `react-paystack` | Payment SDKs, unmaintained-ish; pinned axios via `pnpm.overrides`                                                                      |

## Operations

- **The per-person call limit is per process** (see [DEPLOYMENT.md](DEPLOYMENT.md#single-instance-vs-serverless)); the security counters (code guessing, code e-mails, setup and developer tokens) are in PostgreSQL and are not. Decision: launch on one instance with a flood rule at the CDN/firewall; move the call limit to Redis before running more than one instance. The write-only response cache (`node-cache`, never read by any route) was removed.
- Every API request now has an id (`X-Request-Id`) and leaves one JSON log line; unexpected failures leave an `api.unhandled` line ([DEPLOYMENT.md](DEPLOYMENT.md#logs-and-request-ids)). Left: the 309 older `console.log` calls in handlers are still free text, and no error-reporting service is connected (the hook is `logError`).
- `pnpm preflight` checks the production environment before a deploy; [LAUNCH.md](LAUNCH.md) is the go-live checklist.
- Gmail SMTP for transactional mail is a deliverability and quota risk.
- Uploads: files are buffered in memory and a temp file per upload (cleaned up after the response). Large video uploads should move to direct-to-Cloudinary.
- Webhook signatures: see [ISS-0015](issues/ISS-0015-webhook-signatures-are-checked-against-re-serialised-json.md).

## Structure follow-ups

- `data`, `electricity` and `user` controllers export helpers imported by other controllers. Extract a `src/server/services/` layer.
- Replace the ~120 `privilege === "..."` literals with `@/shared/constants` (`Privilege`, helpers).
- `src/client/lib/router.tsx` emulates react-router so 50 call sites did not change. Moving them to `next/navigation` directly would remove the layer.
- Demo/template pages (`guest/home-one` … `home-seven`) are still routable by URL, as before. Remove the ones that are not used.

## Product questions for the owner

- Should the default landing variant (`guest/home`, used when `NEXT_PUBLIC_AGENT_NAME` is not `DataArena`) also be server-rendered?
- Is pinch-zoom allowed? The legacy viewport disabled it; the port enables it (accessibility).
- Should `/home-*` demo routes be removed?

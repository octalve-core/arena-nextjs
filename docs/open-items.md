# Open items

What is **not** done or **not** verified, most important first. Defects inherited from the legacy code are in [issues/](issues/README.md) and are not repeated here. Last checked against the code: 2026-12-23.

## Not verified

- **No real provider has been exercised.** The VTU vendor, Paystack, Flutterwave, Monnify, Cebiz, mail and Cloudinary are faked in every automated test. Payment widgets have not been run with real money.
- **Content-Security-Policy is report-only**, with the three payment providers' hosts allow-listed ([DEPLOYMENT.md](DEPLOYMENT.md#content-security-policy)). Left: use each widget once with real money, read the `csp.violation` log lines, then build with `CSP_MODE=enforce`. The report endpoint is public, logs one line per report and has no rate limit of its own.
- **Some walkthrough rows cannot be shown.** `pnpm walkthrough` (about 15 minutes, with video) is run by hand, not in CI. What it cannot reach is listed with the reason in `tests/walkthrough/not-demonstrable.json`.

## Money

- Amounts are stored as `numeric(14,2)`, but the code still does its arithmetic in JavaScript floating point. Integer kobo would make it exact.
- Every money path is one database transaction except two. A live purchase is two: the debit with its pending record, then the supplier's answer ([ISS-0070](issues/ISS-0070-a-purchase-interrupted-half-way-took-the-money-and-left-no-record.md)). The agent's bonus to many people is undone by hand if it fails part way.
- A purchase the supplier did not answer stays pending until the agent confirms or fails it: nothing asks the supplier again, and no screen or alert singles these out ([ISS-0069](issues/ISS-0069-a-purchase-the-supplier-did-not-answer-was-refunded.md)). Confirming by hand pays no referral bonus.

## Not wired up

- A reseller can save a webhook address, but nothing calls it (`manageWebhookCalls` in `transactions.controller.ts` has no caller), as in the legacy server. Wiring it up needs a timeout and a refusal of private addresses.

## Code structure

- Purchases, wallet moves, the upgrade fee and the airtime-to-cash payout run through `*.service.ts` files, and all database access is behind `src/server/repositories/`. Registration, login, profile and password reset (`user.controller.ts`) and many reads and simpler writes are still in controllers ([ADR 0006](adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)).
- Two controllers still import a helper from another one: `education` from `user` (`dataValidationControl`) and `wallet` from `electricity` (`referralSystem`).
- Native route handlers are not started ([ADR 0002](adr/0002-express-compatible-adapter-keeps-the-controllers-unchanged.md)): one catch-all route serves the whole API through the Express-style adapter.
- The `REACT_APP_*` fallback is still in `next.config.ts`. Remove it once the legacy deployments have migrated ([ADR 0008](adr/0008-environment-variables-next-public-with-react-app-fallback.md)).
- About 110 `privilege === "..."` literals should use `@/shared/constants`.
- `src/client/lib/router.tsx` emulates react-router so that call sites did not change. Moving them to `next/navigation` would remove the layer.
- The template pages (`guest/home-one` to `home-seven`) are reachable by address only, kept on purpose because other brands' deployments use them.

## Types and lint

- TypeScript `strict` is **off** (`tsconfig.json`) and `any` is pervasive. One `@ts-expect-error typing debt` marker is left (`grep -rn "typing debt" src`). Tighten in steps: per-folder `strict`, then `noImplicitAny`.
- ESLint: no errors, 61 warnings, mostly unused variables and React hook dependencies. Some legacy style rules (`prefer-const`, `no-var`) are switched off in `eslint.config.mjs`.
- Client files keep the legacy mixed naming (PascalCase and kebab-case).

## Rendering

- Only `/` is server-rendered, and only for `DataArena` / `Spike Mobile` deployments (`NEXT_PUBLIC_AGENT_NAME` / `NEXT_PUBLIC_PROVIDER_NAME`). Other deployments' landing (`guest/home`) is still client-rendered.
- `reactStrictMode` is **off** on purpose: the legacy effects are not idempotent (double invocation would fire auth and payment requests twice in development). Turning it on needs an effect audit.
- `DataProvider` calls `useSelector(state => state)`, so the whole tree re-renders on any store change and React-Redux logs a development warning. Selecting per slice is a safe, contained improvement.

## Dependencies on the watch-list

`pnpm audit --prod` is clean and CI fails when it is not. The full `pnpm audit` has two moderate advisories in `minimatch`, reached only through the lint tooling; the fix is a new major version there. Transitive fixes are pinned in `pnpm.overrides` (`package.json`). Several packages predate React 19 or are unmaintained:

| Package                                                                       | Concern                                                                                |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `express-validator@6`                                                         | v7 renames `param` to `path`, breaking the UI's error display                          |
| `react-redux@8`, `redux@4`, `redux-thunk@2`                                   | Work on React 19; v9/v5 are the supported line                                         |
| `reactstrap@9`, `react-transition-group`                                      | Modal paths are exercised by the browser tests; other components untested on React 19  |
| `react18-otp-input`                                                           | Package marked unsupported; replace                                                    |
| `recharts@2`, `react-calendar@4`, `react-paginate@8`                          | Dashboard widgets; rendered by the page tours, interactions untested                   |
| `flutterwave-node-v3`, `flutterwave-react-v3`, `monnify-js`, `react-paystack` | Payment SDKs, unmaintained-ish; `axios` and other transitive packages are pinned above |

## Operations

- **The call limit is per process** ([DEPLOYMENT.md](DEPLOYMENT.md#single-instance-vs-serverless)). The security counters (code guessing, code e-mails, setup and developer tokens) are in PostgreSQL and hold across instances. Decided: launch on one instance with a flood rule at the CDN or firewall, and move the call limit to Redis before running more than one.
- Every API request has an id (`X-Request-Id`) and leaves one JSON log line; unexpected failures leave an `api.unhandled` line ([DEPLOYMENT.md](DEPLOYMENT.md#logs-and-request-ids)). About 300 older `console.log` calls are still free text, and no error-reporting service is connected (the hook is `logError`).
- `pnpm preflight` checks the production environment before a deploy; [LAUNCH.md](LAUNCH.md) is the go-live checklist.
- Gmail SMTP for transactional mail is a deliverability and quota risk.
- Uploads are buffered in memory and written to a temp file, removed after the response. Large video uploads should go straight to Cloudinary.

## Product questions for the owner

- Should the default landing page (`guest/home`, used when `NEXT_PUBLIC_AGENT_NAME` is not `DataArena`) also be server-rendered?
- Is pinch-zoom allowed? The legacy viewport disabled it; the port enables it (accessibility).

## Done since this list was first written

The issue register, the services and repositories for every money flow, pending purchases, the per-person call limit, the agent's rights, the unreachable pages and the move from MongoDB to PostgreSQL ([ADR 0015](adr/0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md)) are finished. The record is in [tasks/](tasks/), [issues/](issues/README.md) and [adr/](adr/README.md).

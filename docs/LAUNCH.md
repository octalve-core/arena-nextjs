# Going live

The checklist from "the code is finished" to "real people are paying". It covers what only the owner can do (accounts, keys, dashboards) and what to check before and after. How the app is built and configured is in [DEPLOYMENT.md](DEPLOYMENT.md); the database move that must finish first is in [postgres-migration.md](postgres-migration.md).

Nothing here is started by the code. Each item says who does it.

## 0. Gate: which database goes live

The decision is PostgreSQL on Neon ([ADR 0015](adr/0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md)). **This gate is met (2026-11-26):** stage 6 of the migration is done (the app connects to PostgreSQL only, and the walkthrough is green from an empty PostgreSQL database). Going live earlier means going live on MongoDB (a replica set), then moving the data later: possible, but then there **is** production data to copy, which the plan assumes there is not.

## 1. Decisions only the owner can make

| Decision                                    | Why it blocks                                                                                                                                                                             | Options                                                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Where the app runs                          | Sets how it is deployed, how logs are read, and whether the per-process call limit is enough (the code-guessing and e-mail limits are in PostgreSQL and hold for any number of instances) | A platform that runs Next.js (Vercel, Render, Railway...) or a server with Node 22 and a proxy     |
| Neon project and region                     | Latency to the app, and the direct and pooled connection strings                                                                                                                          | Same region as the app; one project, a `main` branch for production and a `dev` branch for staging |
| Which payment providers are live on day one | Each needs a live account, keys and a webhook registered                                                                                                                                  | Paystack, Monnify, Flutterwave, Cebiz: any subset; each is independent                             |
| Which VTU provider(s) sell airtime and data | Nothing can be sold without one                                                                                                                                                           | `PROVIDER_*`, `HONOURWORLD_*`, `CEBIZ_*`                                                           |
| Transactional mail                          | Gmail SMTP has a daily limit and spam-folder risk; registration and reset depend on mail                                                                                                  | Keep Gmail for a soft launch, or an SMTP service (the mailer takes any SMTP credentials)           |
| The domain                                  | TLS, `NEXT_PUBLIC_SITE_URL`, the webhook addresses and e-mail links all use it                                                                                                            | One domain, the app on it                                                                          |
| The terms and the privacy policy            | `/terms` and `/privacy` are drafts, and the app stores BVNs ([ISS-0087](issues/ISS-0087-there-are-no-terms-and-no-privacy-policy-to-read.md) lists what only you know)                    | Approve them, or have a lawyer do it                                                               |
| What each staff role may do                 | The limits are our proposal ([ADR 0017](adr/0017-what-staff-may-do-is-one-shared-table-and-anything-else-is-refused.md))                                                                  | Keep them, or say what to change                                                                   |
| A launch date, and what may slip            | Nothing blocks the date any more: every migration stage, the reports included, is done                                                                                                    | What may slip is the owner's list (providers, domain), not the code                                |

## 2. Accounts and keys (owner)

- [ ] Neon production database; **direct** URL for migrations, **pooled** URL for the app (`DATABASE_URL`, `DATABASE_URL_POOLED`).
- [ ] Live keys for each provider going live; the **public** keys go in `NEXT_PUBLIC_*` (they are built into the browser bundle: set them before building).
- [ ] A random `ACCESS_TOKEN_SECRET` (`openssl rand -hex 32`). A new app has no sessions to keep, so there is no old value to reuse.
- [ ] `SETUP_TOKEN` (12 or more characters), used once to create the first agent.
- [ ] `CEBIZ_WEBHOOK_SECRET` if Cebiz funds wallets (its webhook answers 503 until set).
- [ ] Cloudinary account for uploads; a mail account.
- [ ] Domain, TLS, and `TRUSTED_PROXY_HOPS` (the number of proxies in front of the app).
- [ ] Run **one** instance of the app (the call limit is per process; [DEPLOYMENT.md](DEPLOYMENT.md#single-instance-vs-serverless)) and add a rate-limiting rule on `/api/*` at the CDN or firewall, looser than the in-app 60/120/300 a minute, as the outer flood limit.

## 3. Before the deploy (me, or whoever deploys)

- [ ] `pnpm preflight path/to/.env.production` says `READY` ([DEPLOYMENT.md](DEPLOYMENT.md#before-every-deploy-the-pre-flight-check)); read every `warn`.
- [ ] `pnpm check`, `pnpm test:integration` and `pnpm walkthrough` are green on the commit being deployed (the walkthrough builds it, runs every role, and is the regression check for the older React 19 libraries).
- [ ] The commit is on `prod` by pull request from `main` ([ADR 0013](adr/0013-branches-dev-main-prod-promote-one-way.md)).
- [ ] `APP_ENV`, `DEV_TOOLS`, `DEV_TOOLS_TOKEN`, `MAIL_TRANSPORT` and the `DEV_*` login are **unset**.

## 4. The deploy

1. Run the migrations against the **direct** Neon URL.
2. Build with the production environment (the `NEXT_PUBLIC_*` values and `CSP_MODE=report-only`), then start.
3. `GET /api/health` answers `{"status":"ok","db":true}` after the first API request.
4. Open `/setup` with `SETUP_TOKEN` and create the first agent; check the e-mail with the login details arrives.
5. Register the provider webhooks with the live host ([DEPLOYMENT.md](DEPLOYMENT.md#cutover-checklist-from-the-two-legacy-deployments), step 3: paths do not change, only the host).

## 5. Smoke test with real money (small amounts)

Do each once, as a real customer, and watch the logs for `level:"error"` while you do:

- [ ] Register a customer (e-mail code arrives, account activates, wallet exists).
- [ ] Fund the wallet through **each** live provider; confirm one credit only (the webhook may arrive more than once and must not credit twice; this is tested, but confirm it on the real provider).
- [ ] Buy airtime, data, a TV subscription and electricity; each lands in the history with the right recipient and the wallet is debited once.
- [ ] A purchase the provider answers "pending" stays pending and is charged once.
- [ ] Reset a password; change the PIN; update the profile picture (Cloudinary).
- [ ] As the agent: the dashboard numbers, a customer's history, suspend and restore a customer.
- [ ] A purchase made while the provider is unreachable fails cleanly and the wallet is not debited.

## 6. Watching it ([DEPLOYMENT.md](DEPLOYMENT.md#logs-and-request-ids))

- Every answer carries `X-Request-Id`; every request is one JSON log line. A customer who reports a failure gives the id from the response (or the time and their e-mail).
- Alerts worth setting up first: any `level:"error"`; `event:"purchase.unconfirmed"` (a customer's money is held until you settle that purchase); `event:"api.unhandled"`; a burst of `status:429`; `/api/health` failing; the provider balance low (the agent dashboard shows it).
- `csp.violation` lines say what the Content-Security-Policy would block. After a day of real use with none, rebuild with `CSP_MODE=enforce`.

## 7. If it goes wrong

- **A bad deploy:** redeploy the previous commit. The app holds no state outside the database, so there is nothing else to roll back. A database migration that has run is rolled back by a new migration, not by the deploy: keep each migration backward compatible with the previous release.
- **The database:** Neon keeps a point-in-time history; know the window of the plan chosen and test one restore into a branch **before** launch (a branch is a cheap copy).
- **A provider fault:** a purchase the provider refuses, or never receives, fails and is not charged. One it did not answer stays pending and charged until you find out from the provider and confirm or fail it ([ADR 0016](adr/0016-a-purchase-is-recorded-before-the-provider-is-asked.md)). Switching a provider off is an environment change and a restart.
- **A leaked secret:** rotate it at the provider or in the environment; for `ACCESS_TOKEN_SECRET`, rotating signs everyone out, which is the intended effect.

## 8. After launch (not blocking)

Native route handlers in place of the Express-compatible adapter; removing the `REACT_APP_*` fallback; TypeScript `strict`; replacing the React 19 watch-list libraries; Redis for the call limiter if more than one instance runs (launch on one instance with a CDN flood rule); the agent's bulk bonus as one transaction ([open-items.md](open-items.md)).

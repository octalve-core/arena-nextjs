# Deployment

## Requirements

- Node.js **>= 20.9** (CI and `.nvmrc` use 22), pnpm 10 (`corepack enable`).
- PostgreSQL 16 or later reachable from the app (`DATABASE_URL`, and `DATABASE_URL_POOLED` for the running app on a pooler such as Neon's), with the migrations applied (`pnpm db:migrate`, which uses the direct address). Changes to money are one database transaction each ([ADR 0015](adr/0015-the-data-moves-from-mongodb-to-postgresql-in-stages-behind-the-repositories.md)). The compose file in the repo root is a PostgreSQL 18 for **local development only**.
- A reverse proxy / platform that terminates TLS and sets forwarding headers (see "Client IP").

## Build and run

```bash
pnpm install --frozen-lockfile
pnpm build        # NEXT_PUBLIC_* values are inlined here, set them BEFORE building
pnpm start        # next start, honours PORT
```

`NEXT_PUBLIC_*` variables are baked into the browser bundle at build time. Changing them requires a rebuild; server-only variables are read at runtime.

## Environment

See `.env.example` (the full, annotated list). The ones that matter operationally:

| Variable                                   | Where        | Notes                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`, `DATABASE_URL_POOLED`      | server       | **Required.** `DATABASE_URL` is the direct PostgreSQL address (migrations, the command line, scripts, and the running app when the pooled one is not set); `DATABASE_URL_POOLED` is the pooler's address (Neon: the `-pooler` host) for the running app, and must name the same database. Tests use `TEST_DATABASE_URL` (the name must end in `_test`) |
| `ACCESS_TOKEN_SECRET`                      | server       | **Required in production, >= 32 random chars.** The API answers 500 until it is set (`src/server/lib/config.ts`)                                                                                                                                                                                                                                       |
| `LOG_LEVEL`                                | server       | `debug`, `info` (default), `warn`, `error` or `silent`. See "Logs and request ids"                                                                                                                                                                                                                                                                     |
| `CSP_MODE`                                 | build        | `report-only` (default), `enforce` or `off`. See "Content-Security-Policy"                                                                                                                                                                                                                                                                             |
| `TRUSTED_PROXY_HOPS`                       | server       | Number of reverse proxies in front of the app (default 1). See "Client IP"                                                                                                                                                                                                                                                                             |
| `PROVIDER_*`, `HONOURWORLD_*`, `CEBIZ_*`   | server       | VTU upstream providers                                                                                                                                                                                                                                                                                                                                 |
| `PAYSTACK_*`, `MONNIFY_*`, `FLUTTERWAVE_*` | server       | Payment gateways (secret keys server-only; public keys are `NEXT_PUBLIC_*`)                                                                                                                                                                                                                                                                            |
| `SETUP_TOKEN`                              | server       | First-run setup wizard (`/setup`): >= 12 chars. Without it setup is disabled outside development ([ADR 0012](adr/0012-first-run-setup-wizard-creates-the-first-agent.md))                                                                                                                                                                              |
| `CEBIZ_WEBHOOK_SECRET`                     | server       | **Required for Cebiz funding:** HMAC-SHA512 of the raw body in `x-cebiz-signature`; the webhook answers 503 until set ([ISS-0024](issues/ISS-0024-webhooks-failed-open-or-were-unauthenticated.md))                                                                                                                                                    |
| `ADMIN_NOTIFY_EXCLUDE`                     | server       | Comma-separated admin e-mails that should not get "new user" notifications (empty by default)                                                                                                                                                                                                                                                          |
| `APP_ENV`, `DEV_TOOLS`, `DEV_TOOLS_TOKEN`  | build/server | Dev tools (the in-app e-mail inbox). **Leave all unset in production**: they cannot be enabled there ([ADR 0011](adr/0011-dev-tools-are-gated-fail-closed-and-mail-goes-to-an-in-app-inbox.md))                                                                                                                                                        |
| `MAIL_USER`, `MAIL_PASS`                   | server       | Gmail SMTP for transactional mail (templates in `src/server/views/mail`)                                                                                                                                                                                                                                                                               |
| `CLOUDINARY_*`                             | server       | Image/video uploads (`/api/v1/file`)                                                                                                                                                                                                                                                                                                                   |
| `DASHBOARD_ENDPOINT`, `BACKEND_ENDPOINT`   | server       | Used in e-mail links, and by the server to reach its own `/api/v1/direct/*` catalogue endpoints during purchases. **Both are now the same origin** (the site URL). If `BACKEND_ENDPOINT` is unset, the loopback address and `PORT` are used.                                                                                                           |
| `NEXT_PUBLIC_AGENT_NAME`                   | build        | `DataArena` selects the standalone, server-rendered landing page                                                                                                                                                                                                                                                                                       |
| `NEXT_PUBLIC_BASE_URL`                     | build        | Leave empty: the UI calls `/api/v1/...` on the same origin                                                                                                                                                                                                                                                                                             |
| `NEXT_PUBLIC_SITE_URL`                     | build        | Canonical URL for metadata, `sitemap.xml`, `robots.txt`                                                                                                                                                                                                                                                                                                |

Existing deployments that still set `REACT_APP_*` keep working: `next.config.ts` maps each one to its `NEXT_PUBLIC_*` name when the latter is unset.

## Cutover checklist (from the two legacy deployments)

1. Point the new app at its PostgreSQL database and run `pnpm db:migrate`. There is no data copy: the legacy deployments' MongoDB is not read (there is no production data to carry over, ADR 0015).
2. Copy the server env vars; rename/duplicate `REACT_APP_*` to `NEXT_PUBLIC_*` (optional, see above). Set `ACCESS_TOKEN_SECRET` to the **same value** as before so existing sessions stay valid.
3. Update provider dashboards: webhook **host** changes, **paths do not**:
   - Paystack: `/api/v1/wallet/manage-webhook`
   - Monnify: `/api/v1/wallet/manage-webhook-monnify`
   - Flutterwave: `/api/v1/wallet/manage-webhook-flutterwave`
   - Cebiz: `/api/v1/wallet/manage-webhook-cebiz`
   - Transactions webhook: `/api/v1/transactions/manage-transaction-webhook`
4. Resellers using API keys keep the same base path (`/api/v1/...`); only the host changes.
5. Remove the old `_redirects`/Netlify SPA rewrite. Next.js serves every route itself.
6. Verify: `GET /api/health` returns `{"status":"ok","db":true}` after the first API request.

## Before every deploy: the pre-flight check

```bash
pnpm preflight path/to/.env.production      # or with the variables already in the shell
```

Checks the production environment (the signing secret, the database address, dev tools off, https addresses, a wallet funding provider, a VTU provider, mail, the Cebiz webhook secret...) and exits 1 when something is not fit for real money. It prints variable **names** only, never a value. `fail` means do not go live; `warn` means go live only knowingly. The checks are in `src/server/lib/preflight.ts`.

## Logs and request ids

Every `/api/v1/*` answer carries an `X-Request-Id` header (a plain id sent by a proxy or the caller is kept; anything else is replaced by a new one). Every request leaves **one JSON line**:

```json
{
	"ts": "2026-11-17T10:00:00.000Z",
	"level": "info",
	"event": "api.request",
	"requestId": "…",
	"method": "POST",
	"path": "/api/v1/user/login",
	"status": 200,
	"ms": 84,
	"userId": "…",
	"channel": "auth"
}
```

- The line holds the path only: never the query string, headers, body or a token.
- Status 500 and above is logged at `error` (stderr); an unexpected failure adds an `api.unhandled` line with the message and stack and the same `requestId`. When someone reports a failure, ask for the id from the response header and search for it.
- `csp.violation` (warn) lines come from the Content-Security-Policy report endpoint (below).
- Hosting platforms (Vercel, Render, a container's stdout) index JSON lines as they are. Useful alerts: any `level:"error"`; `event:"api.unhandled"`; the rate of `status:429`.
- There is no error-reporting service wired in. The `api.unhandled` line is the hook: a service such as Sentry or Datadog can be added at `logError` in `src/server/lib/logger.ts` without touching the callers.

## Content-Security-Policy

Pages carry a Content-Security-Policy that names the payment providers' hosts (Paystack, Flutterwave, Monnify) for scripts, frames and connections, and closes everything else: other origins, plugins, `<base>`, form posts elsewhere, being framed by another site (`src/shared/csp.ts`). `'unsafe-inline'` stays for scripts and styles because Next.js writes inline bootstrap scripts and the client library writes inline styles.

`CSP_MODE` (read at **build** time):

| Value                   | What it does                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `report-only` (default) | The browser blocks nothing and reports what it **would** block to `/api/csp-report` |
| `enforce`               | The browser blocks what the policy does not allow                                   |
| `off`                   | No policy                                                                           |

Going from report-only to enforce: deploy in `report-only`, use every payment widget once (a small real payment through each provider), then search the logs for `"event":"csp.violation"`. Add each legitimate host to `src/shared/csp.ts` (with a test), and rebuild with `CSP_MODE=enforce` only when a full day of real use shows none. The report endpoint logs the directive, the blocked address and the page path only, and answers 204 to anything.

## Client IP and rate limiting

The API limits calls per signed-in person, and per client IP for anyone else (60/120/300 requests per minute by mount, see [functions/](functions/index.md)). The IP comes from, in order: `cf-connecting-ip` / `x-vercel-forwarded-for` (set by the edge), then the **Nth entry from the right** of `X-Forwarded-For` (`TRUSTED_PROXY_HOPS`, default 1), then `x-real-ip`. The left-most entry is client-supplied and is deliberately ignored, otherwise anyone could rotate it to dodge the limiter. If you run **two** proxies (e.g. CDN + load balancer) set `TRUSTED_PROXY_HOPS=2`.

Request bodies are capped (1 MB for JSON/urlencoded, 25 MB for multipart uploads); larger requests get `413`.

## Single instance vs serverless

The **security counters** (wrong activation and reset codes, wrong transaction PINs, code e-mails per address and per mailbox, the setup and developer tokens) are kept in PostgreSQL (`rate_limits`), so they hold however many instances or serverless functions run: ten wrong codes in 15 minutes is ten, not ten per instance (ISS-0057, ISS-0058). The general per-person call limit (`rateLimit`) is still **in-process**: exactly right for one long-running Node process; with several instances each keeps its own count, so the call limit is looser than configured (up to N times with N instances; it protects capacity, not secrets). The app holds no other per-process state: the unused provider-data cache (`node-cache`) was removed, so nothing else depends on which instance answers.

**Launch on one instance**, and put a flood rule in front of the app as the outer limit: a rate-limiting rule on `/api/*` at the CDN/firewall (Cloudflare, or your host's equivalent), keyed on the client IP, set looser than the in-app limits (60/120/300 a minute) so it only stops floods and the in-app limit still shapes normal use. Before running more than one instance, or on serverless hosting where instances come and go, move `rateLimit` to a shared store (Redis); tracked in [open-items.md](open-items.md).

Email templates are read from disk at runtime; `next.config.ts` (`outputFileTracingIncludes`) ensures they ship with the API bundle.

## Security headers

Pages get `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy` and (production) HSTS; the API adds `no-store`, `nosniff` and permissive CORS (`*`, same as the legacy server). A Content-Security-Policy is sent in report-only mode because the payment widgets inject scripts and frames; see [Content-Security-Policy](#content-security-policy).

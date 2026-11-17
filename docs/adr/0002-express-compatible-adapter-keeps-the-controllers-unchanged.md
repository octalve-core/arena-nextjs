# 0002 — An Express-compatible adapter keeps the controllers unchanged

Status: Accepted
Decided by: project owner (answered question by question, 2026-11-15) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The API is 18 Express routers and 14 controllers (largest: `WalletController` ~5.5k lines) that use only a narrow slice of Express: `req.body/query/params/header(s)/files/user/ip/method/path/baseUrl`, `res.status().json()/set()`, `express-validator` chains and `express-rate-limit`. Controllers also wrap `res.json`/`res.status` (idempotency middleware).

## Decision

`src/server/http/` provides `Router`, `ApiRequest`, `ApiResponse`, a body/multipart parser and a dispatcher (`app.ts`) that mirrors the legacy mount table and limiter tiers. Handlers keep their `(req, res, next)` shape and are only given types. Behaviour copied on purpose: first-send wins (a second `res.json` throws like Express), `next()` fall-through between matching routes, `{error:[{msg,param}]}` bodies, `Route not found` as 400, permissive CORS.

## Owner decision

Accepted. The adapter is a bridge, not the destination: controllers move to native Next route handlers module by module, starting with the low-risk ones (faqs, notification, feedback), after the services layer ([ADR 0006](0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)) exists and contract tests cover each module. Until then the adapter stays faithful to Express semantics.

## Alternatives Considered

- **Per-endpoint rewrite to `NextResponse`:** high regression risk on money-moving code with no tests to protect it.
- **Run Express inside Next (custom server):** loses route handlers/Turbopack/serverless, and defeats the single-app goal.

## Consequences

- Payment logic ported with near-zero diff; legacy bugs are visible and preserved ([ADR 0007](0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)).
- We now own a small framework (~600 lines) that must stay faithful to Express semantics where controllers rely on them.
- Intentional differences are listed in [legacy-repos.md](../legacy-repos.md).
- **Revisit if:** Controllers are rewritten as native route handlers, or the adapter needs features beyond the current slice (streams, sockets).

## Enforced by

`tests/unit/router.test.ts`, `request.test.ts`, `api-dispatch.test.ts` (21 cases) plus the e2e API contract and login specs.

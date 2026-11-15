# 0006 — Source layout: feature modules on the server, role folders on the client

Status: Proposed
Decided by: implementation (pending owner review; owner asked for the best structure) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The legacy layout was layer-first with inconsistent names: `Routes/DataRoutes.js` vs `AirtimeRoute.js`, `FileUpload.js` inside routes, models with and without a `Model` suffix, the mailer under `middleware/`, and client folders `Pages`/`Views`/`Screens` whose meaning (user/agent/signed-out) was only visible in `PageRender`. `src/pages` would also collide with the Next.js Pages Router on case-insensitive filesystems.

## Decision

**Server** (`src/server`): `modules/<mount>/<mount>.routes.ts` + `*.controller.ts` (folder name = API mount, so `/api/v1/wallet` ↔ `modules/wallet/`); `models/<name>.model.ts` (shared domain entities, kebab-case); `middleware/` (auth, idempotency, rate-limiter); `lib/` (db, cache, mailer, api-helpers, config); `http/` (adapter); `views/mail/` (templates). **Client** (`src/client`): `guest/` (signed-out), `portal/` (signed-in user), `agent/`, `components/`, `store/` (Redux + context), `utils/`, `styles/`, `lib/`, `shell/` (entry/routing). Roles are named after who sees them. 238 files were moved and 547 imports rewritten by a script, verified by `tsc`, unit tests, build and e2e.

## Alternatives Considered

- **Keep the legacy layout:** inconsistent names, the `pages` hazard.
- **Fully split models into modules:** models are shared across modules (User, Wallet, Transaction), so central models + per-feature routes/controllers is the honest boundary.

## Consequences

- Cross-module imports exist because `data`, `electricity` and `user` controllers export helpers used by other controllers; extracting a `services/` layer is future work (open-items).
- Client component file names remain mixed (PascalCase and kebab-case) as in the legacy code.
- **Revisit if:** The `services/` extraction happens, or the team prefers co-locating models with their primary module.

## Enforced by

Compiler + tests (`pageRegistry` freshness test, route docs generator reads `modules/*/*.routes.ts`).

# Data Arena (arena-nextjs): Project Status & Handover

> **Scope:** the VTU platform (airtime, data, cable TV, electricity, exam pins, wallets, agents/resellers) as a single Next.js app: frontend and API in one deployable.
> **Origin:** ported from `Data-Arenna` (Create React App) and `Data-Arenna-Api` (Express + Mongoose; the data is on PostgreSQL now). Both legacy repos are untouched; see [legacy-repos.md](legacy-repos.md).
> **Taking over? Read sections 1, 4 and 5 below, then [open-items.md](open-items.md), then [issues/](issues/README.md).**
> **Waiting for the owner:** the terms and the privacy policy are drafts, and the staff role limits are a proposal ([task 0010](tasks/0010-sales-report-administration-and-legal-pages.md)).

---

## 1. What this is

| Layer    | Where         | Notes                                                                                                                                                                                                    |
| -------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routing  | `src/app/`    | Landing page (`/`, server-rendered), root layout, catch-all, `/api/v1/[...path]`, `/api/health`                                                                                                          |
| Frontend | `src/client/` | The legacy React dashboard in TypeScript. Page selection by URL + role (`shell/PageRender.tsx`)                                                                                                          |
| API      | `src/server/` | 20 feature modules, 136 route/method pairs, 30 tables on PostgreSQL behind repositories (`src/server/repositories/`). Legacy paths and response shapes; fixed defects are in [issues/](issues/README.md) |
| Shared   | `src/shared/` | Types/constants/formatters used by both sides ([ADR 0005](adr/0005-shared-code-lives-in-src-shared-and-imports-nothing-from-client-or-server.md))                                                        |

The API keeps its Express-style `(req, res)` handlers. A small adapter (`src/server/http/`) runs them inside a Next.js route handler ([ADR 0002](adr/0002-express-compatible-adapter-keeps-the-controllers-unchanged.md)). The URL contract (`/api/v1/...`) and response shapes are unchanged, so payment-provider webhooks and API-key resellers keep working.

## 2. Architecture decisions worth knowing

- One app, one deployable ([ADR 0001](adr/0001-one-nextjs-app-serves-the-frontend-and-the-api.md)).
- The dashboard is **client-rendered** and mounted **once** from the root layout; `/` alone is server-rendered ([ADR 0004](adr/0004-the-app-shell-is-client-rendered-and-lives-in-the-root-layout.md)). Mounting it from a page would remount the whole app on every URL change.
- Runtime is **React 19** (Next's App Router bundles it); the project depends on it explicitly ([ADR 0010](adr/0010-react-19-is-the-runtime.md)).
- express-validator 6 is deliberately kept ([ADR 0003](adr/0003-mongoose-6-and-express-validator-6-are-kept-for-now.md)); Mongoose is gone (ADR 0015).
- Legacy bugs are **preserved and marked**, never silently fixed ([ADR 0007](adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)); the register is in [issues/](issues/README.md).

## 3. Status

Checked 2026-12-23.

| Area                      | State                                                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| API port                  | Complete: 20 mounts, 136 route/method pairs                                                         |
| Frontend port             | Complete: 76 registered pages (17 guest, 18 portal, 41 agent) plus the server-rendered landing page |
| Type check                | `tsc` clean (strict mode **off**; see open-items)                                                   |
| Unit tests                | 516 passing                                                                                         |
| Integration tests         | 427 passing: the API against a real PostgreSQL, providers faked                                     |
| PostgreSQL tests          | 305 passing: repository behaviour                                                                   |
| Browser tests             | 15 on the production build, run by CI; the full walkthrough (`pnpm walkthrough`) is run by hand     |
| Lint                      | 0 errors, 61 tracked warnings                                                                       |
| Dependency audit          | `pnpm audit --prod`: no known vulnerabilities                                                       |
| Not covered by automation | Real providers, payment widgets and mail delivery; see [open-items.md](open-items.md)               |

## 4. Working here (the fast loop)

```bash
pnpm dev            # Turbopack dev server (regenerates the page registry first)
pnpm check          # typecheck + prettier + unit tests, a few seconds
pnpm e2e:full       # PostgreSQL (Docker) + seed + PRODUCTION build + all browser specs, ~1 minute
```

- Prefer `PW_PROD=1`/`pnpm e2e:prod` for browser tests. In dev mode, parallel workers all trigger cold Turbopack compiles and time out.
- Results land in `out/` (Playwright HTML report, traces, screenshots, JUnit).
- `pnpm db:up` starts PostgreSQL 18 on `127.0.0.1:5433` (`ARENA_PG_PORT` moves it when that port is taken; `pnpm db:migrate` makes the tables). `pnpm seed` creates `walkthrough.user@example.test` and `walkthrough.agent@example.test` (password in `scripts/seed-dev.ts`); it refuses to touch non-local databases.
- Add a page: drop a file under `src/client/{guest,portal,agent}/`; `pnpm gen:pages` (automatic before dev/build) registers it. A unit test fails if the registry is stale.
- Add an endpoint: edit `src/server/modules/<mount>/<mount>.routes.ts`; `pnpm docs:gen` refreshes [functions/](functions/index.md).
- Formatting is Prettier (tabs, double quotes). `pnpm format` before committing.

## 4b. Branches

`dev` (daily work) → `main` (integration/staging) → `prod` (production), promoted one way by pull request; hotfixes branch from `prod` and are merged back. See [ADR 0013](adr/0013-branches-dev-main-prod-promote-one-way.md). Remote: `github.com/octalve-core/arena-nextjs`.

## 5. Conventions

- **Layout:** feature modules on the server (`modules/<mount>/`), role-named folders on the client ([ADR 0006](adr/0006-source-layout-feature-modules-on-the-server-role-folders-on-the-client.md)).
- **Imports:** `src/shared` imports nothing from `client/` or `server/` (enforced by a unit test and an ESLint rule).
- **Env:** server secrets have no prefix; browser-visible values are `NEXT_PUBLIC_*` and are inlined **at build time** ([ADR 0008](adr/0008-environment-variables-next-public-with-react-app-fallback.md)).
- **Legacy markers:** `@ts-expect-error LEGACY BUG: ...` marks a defect carried over from the old code (see issues/); `@ts-expect-error typing debt: ...` marks a missing type. Both fail the build when they become unnecessary, so fixed code cannot keep a stale marker.
- **Never commit** real secrets. `.env.example` is the template; `.env*` is git-ignored.

## 6. Reading order

1. This file, then [DEPLOYMENT.md](DEPLOYMENT.md)
2. [open-items.md](open-items.md) and [issues/](issues/README.md)
3. [adr/](adr/README.md)
4. Reference: [functions/](functions/index.md) (API), [pages/](pages/index.md), [components/](components/index.md)
5. [development-history/](development-history/migration-log.md) and [tasks/](tasks/)

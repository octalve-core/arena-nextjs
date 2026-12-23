# Data Arena (arena-nextjs)

VTU platform (airtime, data, cable TV, electricity, exam pins, wallets, agents) as **one Next.js 16 app**: the
React dashboard and the REST API (`/api/v1/*`) ship together. Ported from two legacy repos, `Data-Arenna`
(CRA frontend) and `Data-Arenna-Api` (Express + Mongoose; the data now lives in PostgreSQL), which are left untouched.

## Quick start

```bash
nvm use                      # Node 22 (>= 20.9 works)
corepack enable              # pnpm 10 (pinned in package.json)
pnpm install
cp .env.example .env.local   # fill in at least ACCESS_TOKEN_SECRET (DATABASE_URL is set for the local database)
pnpm db:up                   # local PostgreSQL 18 on 127.0.0.1:5433 (Docker)
pnpm db:migrate              # the tables
pnpm seed                    # two local test accounts (user + agent)
pnpm dev                     # http://localhost:3000
```

## The fast loop

| Goal                         | Command                     | Typical time                   |
| ---------------------------- | --------------------------- | ------------------------------ |
| Develop                      | `pnpm dev`                  | Turbopack, on-demand           |
| Type check                   | `pnpm typecheck`            | ~20 s                          |
| Unit tests (no DB)           | `pnpm test`                 | ~5 s                           |
| Lint / format                | `pnpm lint` / `pnpm format` |                                |
| Everything static            | `pnpm check`                | typecheck + format + test      |
| Browser walkthrough (no DB)  | `pnpm e2e`                  | dev server, cold compile       |
| Browser walkthrough (prod)   | `pnpm e2e:prod`             | ~1 min incl. build             |
| **Full walkthrough with DB** | `pnpm e2e:full`             | PostgreSQL + seed + prod build |
| Regenerate API/page docs     | `pnpm docs:gen`             |                                |

Test output (Playwright report, traces, screenshots, JUnit) is written to `out/` (git-ignored).

## Layout

```
src/app/              Next.js routing only: layout, landing page, catch-all, /api
src/client/           the browser app (guest/ portal/ agent/ pages, components/, store/, shell/)
src/server/           the API (modules/<mount>/ with controller + service, repositories/, models/, middleware/, lib/, http/, views/mail/)
src/shared/           code used by both sides (imports nothing from client/ or server/)
docs/                 handover, ADRs, API/page references, issues, history
e2e/  tests/unit/     Playwright walkthroughs, Vitest unit tests
scripts/              page-registry + docs generators, local seed
```

Start with [docs/HANDOVER.md](docs/HANDOVER.md).

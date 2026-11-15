# Migration log (append-only)

Newest at the bottom. Add an entry per working session; never rewrite old ones.

## 2026-11-14 — Start

- New repo `arena-nextjs`; legacy repos read-only. Scaffolding, backend port, frontend port, first type-check (1188 errors).
- Decision: do not change legacy behaviour while porting ([ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)).

## 2026-11-15

- Frontend and API type-checked clean; `src/shared` introduced; pnpm + Prettier; Vitest + Playwright; Docker MongoDB + seed.
- First production build. Dependency audit: 7 advisories → 0 (nodemailer 10, cloudinary 2, uuid 11, axios/joi overrides).
- Source restructure (238 files, 547 imports) with a script; verified.
- Browser walkthrough found: stale-DOM error from hand-removing the preloader; `react-toastify@9` incompatible with React 19; public pages unreachable when signed out. All fixed; React 19 adopted.
- Landing page server-rendered at `/`; app moved to the root layout.
- Gap review: body limits, trusted-proxy IP, temp-file cleanup, DB timeout, secret guard, health endpoint, headers, ESLint.
- Docs written; 17 issues logged.
- **State at the end of the day:** typecheck 0 errors, 33 unit tests, 15/15 browser tests on the production build, audit clean, lint 0 errors / 85 warnings.

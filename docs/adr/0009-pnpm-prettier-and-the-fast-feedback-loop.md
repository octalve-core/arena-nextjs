# 0009 — pnpm, Prettier and a fast feedback loop

Status: Accepted
Decided by: project owner (requested pnpm and Prettier) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The owner asked for pnpm, a Prettier formatter, and the fastest possible development/build/test/browser-walkthrough loop, with test results kept under `out/`.

## Decision

pnpm 10 (pinned in `packageManager`, build scripts allow-listed). Prettier with the legacy style (tabs, double quotes) formatting the whole repo; `eslint-config-prettier` avoids rule overlap. Turbopack dev; Vitest for unit tests (~5 s, no database); Playwright for browser walkthroughs, preferably against the **production build** (~1 min including build, stable) with a local Docker MongoDB and a seed script that refuses non-local databases. Reports/traces/JUnit go to `out/`. `pnpm check` = typecheck + format check + unit tests; CI runs the same plus lint, audit and the e2e walkthrough.

## Alternatives Considered

- **Dev-server e2e as the default:** parallel workers trigger cold compiles and time out.
- **Jest:** slower to configure/run than Vitest for this setup.

## Consequences

- The e2e walkthrough covers login, navigation and page rendering, not purchases or payment callbacks (needs provider sandboxes).
- The CI workflow in `.github/workflows/ci.yml` has not been run on GitHub yet.
- **Revisit if:** Provider sandboxes are available to extend e2e into purchase flows.

## Enforced by

`package.json` scripts, `playwright.config.ts`, `vitest.config.ts`, `.github/workflows/ci.yml`.

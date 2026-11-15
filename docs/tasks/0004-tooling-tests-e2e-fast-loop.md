# 0004: Tooling: tests, e2e, formatter, fast loop

- **Period / Focus:** 2026-11-15
- **Status:** Done
- **Assignee:** Claude (with the project owner)

> **How to tick:** change `[ ]` to `[x]`.

---

## 1. Objective

The owner asked for the fastest development/build/test/walkthrough loop, pnpm, Prettier and results under `out/`.

## 2. What was done and how it was checked

- Vitest (unit, no DB), Playwright (browser), Docker MongoDB on a private port, seed script that refuses non-local databases.
- Browser tests run against the **production build** by default (dev-server cold compiles time out under parallel workers).
- All reports/traces/JUnit → `out/` ([ADR 0009](../adr/0009-pnpm-prettier-and-the-fast-feedback-loop.md)).

## 3. Done when

- [x] `pnpm check` green
- [x] `pnpm e2e:full`: 15/15 on the production build
- [x] CI workflow written (not yet run on GitHub)

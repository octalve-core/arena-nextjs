# ISS-0003 — Data-transactions date filter reads `find` inside its own declaration

Severity: Medium · Status: Open (preserved from legacy)
Affects: `GET /api/v1/transactions/data` with a specific date in `streamline`
Where: `src/server/modules/transactions/transactions.controller.ts:278`

## What is wrong

`let date1 = ..., find = { ...find, createdAt: ... }` declares a block-scoped `find` whose initialiser spreads itself (temporal dead zone).

## Behaviour

Filtering by a concrete date (the `else` branch for valid dates) throws `ReferenceError` and returns 500. Day/week/month presets use another branch and are unaffected.

## Suggested fix

Rename the inner variable, or assign to the outer `find`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

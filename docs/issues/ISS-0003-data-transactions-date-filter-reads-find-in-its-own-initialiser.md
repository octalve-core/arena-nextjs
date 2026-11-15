# ISS-0003 — Data-transactions date filter reads `find` inside its own declaration

Severity: Medium · Status: Fixed
Affects: `GET /api/v1/transactions/data` with a specific date in `streamline`
Where: `src/server/modules/transactions/transactions.controller.ts:278`

## What is wrong

`let date1 = ..., find = { ...find, createdAt: ... }` declares a block-scoped `find` whose initialiser spreads itself (temporal dead zone).

## Behaviour

Filtering by a concrete date (the `else` branch for valid dates) throws `ReferenceError` and returns 500. Day/week/month presets use another branch and are unaffected.

## Fix

`dayRangeFor(date)` (`src/server/lib/date-range.ts`) replaces the block. The inner `find` is gone (assigning to the outer one), and the bounds were also reversed (`$gte` tomorrow, `$lt` yesterday: an empty range), so a date filter could never have matched anything. The day is now the same Nigerian-midnight window the day/week/month presets use. Tests: `tests/unit/date-range.test.ts`; the compiler guards the shadowing.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

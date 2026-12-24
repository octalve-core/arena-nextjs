# ISS-0077 — counts of zero were left blank ("( times)")

Severity: Low · Status: Fixed
Affects: the statistics pages under `/wallets`, the totals on `/users/upgrade`
Where: `src/client/agent/wallets/{manage-transactions,provider,find-transactions}.tsx`, `src/client/agent/users/upgrade.tsx`

## What was wrong

The store's `numberWithCommas` renders nothing for zero (the old app did the same), so a count of none read "( times)" and the "approved" and "declined" boxes were empty.

## Fix

The counts go through `timesLabel` (`src/client/lib/count.ts`), which writes "0 times"; the two boxes show 0. The store's formatter is unchanged, since other screens rely on it rendering nothing.

## Tests

`tests/unit/screen-texts.test.ts`, `e2e/authenticated.spec.ts`.

## How it was found

The gap check of 2026-12-23.

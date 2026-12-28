# ISS-0086 — an action on several transactions always claimed success

Severity: Low · Status: Fixed
Affects: `PUT /api/v1/transactions/mark-delete`, `/mark-fail`, `/mark-success`
Where: `respondForSeveral` in `src/server/modules/transactions/transactions.controller.ts`

## What was wrong

Transactions that are settled, or that the provider is still being asked about, are left alone, which is right. The answer said "successfully" all the same, even when nothing had been done.

## Fix

The answer says "2 of 5 transactions failed" and why the others were not. When none was done it is an error (400). When all were done nothing changes.

## Tests

`tests/integration/transactions-controller.test.ts`.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.

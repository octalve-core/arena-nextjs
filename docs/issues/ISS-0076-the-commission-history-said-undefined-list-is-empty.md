# ISS-0076 — an empty commission history said "undefined list is empty"

Severity: Low · Status: Fixed
Affects: `/wallets/commissions`
Where: `BonusCommission` in `src/client/components/Wallets/index.tsx`

## What was wrong

The commission pages render the list without a `type`, and the empty text printed it.

## Fix

Without a type it says "commission list is empty", which is what it lists.

## Tests

`e2e/authenticated.spec.ts`.

## How it was found

The gap check of 2026-12-23.

# ISS-0008 — `fundWallet` rollback reads an undefined `amount`

Severity: Low · Status: Fixed
Affects: `POST /api/v1/wallet/manage-paystack` (failure path)
Where: `src/server/modules/wallet/wallet.controller.ts:1347`

## What is wrong

In the `catch` block that reverses the wallet-history record, the compensating debit uses `Number(amount)`; `amount` is not in scope there.

## Behaviour

When the credit flow fails midway, the compensating update throws, so the rollback does not complete.

## Fix

The compensating step is corrected, not only the variable. The wallet is credited only when `autoFund` is enabled, but the legacy rollback ran in the opposite case (and used an out-of-scope variable), so fixing the variable alone would have debited a wallet that was never credited. Now a `walletCredited` flag records the credit and the rollback undoes exactly that amount with an atomic `$inc`. Tests: `tests/unit/wallet-fixes.test.ts` (auto-funded, pending flow, happy path).

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

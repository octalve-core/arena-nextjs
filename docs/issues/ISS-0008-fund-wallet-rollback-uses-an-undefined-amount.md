# ISS-0008 — `fundWallet` rollback reads an undefined `amount`

Severity: Low · Status: Open (preserved from legacy)
Affects: `POST /api/v1/wallet/manage-paystack` (failure path)
Where: `src/server/modules/wallet/wallet.controller.ts:1347`

## What is wrong

In the `catch` block that reverses the wallet-history record, the compensating debit uses `Number(amount)`; `amount` is not in scope there.

## Behaviour

When the credit flow fails midway, the compensating update throws, so the rollback does not complete.

## Suggested fix

Use the amount of the transaction being reversed.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

# ISS-0002 — Paystack webhook references an undefined `dataRes`

Severity: High · Status: Fixed
Affects: `POST /api/v1/wallet/manage-webhook` (public; called by Paystack)
Where: `src/server/modules/wallet/wallet.controller.ts:232`

## What is wrong

`WebhookLinkPaystack` builds a `WalletHistory` with `data: dataRes`; `dataRes` is not declared in that function.

## Behaviour

On a `charge.success` event the credit path throws after the lookups, before the wallet is credited by the webhook. The client-driven `POST /manage-paystack` (`fundWallet`) is a separate path. Static analysis; confirm with a Paystack test event.

## Fix

The webhook stores the event payload (`data`) as the history data, the same as the other branch of the handler. The branch was also unreachable because of [ISS-0022](ISS-0022-paystack-webhook-lookups-never-matched.md). Tests: `tests/unit/wallet-fixes.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

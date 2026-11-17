# ISS-0001 — `transferFund` reads an undefined `pin`

Severity: High · Status: Fixed
Affects: `PUT /api/v1/wallet/manage-wallet`
Where: `src/server/modules/wallet/wallet.controller.ts:2300` and `:2308`

## What is wrong

`pin` is never read from `req.body` (or anywhere) before `if (!pin)` and `bcrypt.compare(pin, ...)`.

## Behaviour

For a web/app (non-API) user whose wallet has a PIN set, the handler throws `ReferenceError: pin is not defined`, which the surrounding `catch` turns into a 500. Static analysis; not exercised against a live wallet, confirm before prioritising.

## Fix

`pin` is read from `req.body` like every other purchase endpoint (`data`, `airtime`, ...); both markers removed. Tests: `tests/unit/wallet-fixes.test.ts` (PIN required, wrong PIN, right PIN reaches the balance check, no-PIN wallet and API channel). The client has no wallet-to-wallet transfer screen, so only the API reached this path.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

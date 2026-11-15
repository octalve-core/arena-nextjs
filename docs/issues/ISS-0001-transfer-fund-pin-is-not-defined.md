# ISS-0001 — `transferFund` reads an undefined `pin`

Severity: High · Status: Open (preserved from legacy)
Affects: `PUT /api/v1/wallet/manage-wallet`
Where: `src/server/modules/wallet/wallet.controller.ts:2300` and `:2308`

## What is wrong

`pin` is never read from `req.body` (or anywhere) before `if (!pin)` and `bcrypt.compare(pin, ...)`.

## Behaviour

For a web/app (non-API) user whose wallet has a PIN set, the handler throws `ReferenceError: pin is not defined`, which the surrounding `catch` turns into a 500. Static analysis; not exercised against a live wallet, confirm before prioritising.

## Suggested fix

Destructure `pin` from `req.body` with the other fields and validate it in the route (`check("pin")`).

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

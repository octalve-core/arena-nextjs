# ISS-0009 — `RegisterUser` rollback uses an undefined `monnifyAccessToken`

Severity: Low · Status: Fixed
Affects: `POST /api/v1/user/register` (failure path with Monnify enabled)
Where: `src/server/modules/user/user.controller.ts:434`

## What is wrong

`const monnifyAccessToken = await getMonnifyAccessToken()` is declared inside an earlier block of the same function (`:160`), so it is out of scope at the rollback (`:434`).

## Behaviour

Deleting the just-created Monnify reserved account during rollback throws.

## Fix

`monnifyAccessToken` is function-scoped (`var`), so the rollback can authenticate the delete of the reserved account it created. Tests: `tests/unit/register-user.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

# ISS-0010 — `confirmEmail` is unrouted and reads an undefined `newUser`

Severity: Low · Status: Open (dead code)
Affects: none: not mounted (the router uses `confirmEmail2` for `POST /api/v1/user/otp`)
Where: `src/server/modules/user/user.controller.ts:755`

## What is wrong

`...newUser?._doc` references an undefined `newUser`.

## Behaviour

Unreachable today. If it were mounted, the mail step would throw and the `catch` would revert `isEmailVerified`.

## Suggested fix

Delete the function, or fix and route it.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

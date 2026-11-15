# ISS-0019 — Guessable placeholder password, secrets in logs, and `Math.random` PINs

Severity: Medium · Status: Fixed
Affects: agent creation and activation, every e-mailed PIN
Where: `user.controller.ts` (`RegisterAgent`, `confirmEmail2`), `src/server/lib/api-helpers.ts` (`getUniquePasscode`)

## What is wrong

1. `RegisterAgent` stored the fixed password `@Pass4019` until the agent activated.
2. `confirmEmail2` `console.log`ged the generated agent password in clear text.
3. `getUniquePasscode` (activation/reset PINs and the generated agent password) used `Math.random()`, which is predictable.

## Fix

1. The placeholder is `crypto.randomBytes(24)` and is never shown or e-mailed (activation replaces it).
2. The log line is removed (the password is delivered by e-mail only).
3. `getUniquePasscode` uses `crypto.randomInt`.

Unit tests: `tests/unit/setup.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

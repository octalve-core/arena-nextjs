# ISS-0004 — Airtime-to-cash min/max checks use `errArr` before it is declared

Severity: Medium · Status: Fixed
Affects: `POST /api/v1/airtime/converter`
Where: `src/server/modules/airtime/airtime-converter.controller.ts:279` and `:287` (declared at `:293`)

## What is wrong

`errArr?.push(...)` runs before `let errArr = []` (temporal dead zone).

## Behaviour

When the use-case settings define `airtimeToCashMini/Max` and the amount is outside them, the intended 400 message is replaced by a `ReferenceError` (500).

## Fix

`errArr` is declared before the minimum/maximum checks that push to it, so amount-limit violations are answered with a 400 together with any missing bank fields. Tests: `tests/unit/converter-fixes.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

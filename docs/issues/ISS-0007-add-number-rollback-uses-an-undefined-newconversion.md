# ISS-0007 — Converter-number rollback uses an undefined `newConversion`

Severity: Low · Status: Fixed
Affects: `POST /api/v1/airtime/converter-number`
Where: `src/server/modules/airtime/airtime-converter.controller.ts:439` and `:441`

## What is wrong

`newConversion` is declared with `let` inside the `try` block and then read in the `catch` block, where it is out of scope. The rollback also calls `AirtimeConverter.findByIdAndDelete(...)` although the record is a `ConversionNumber` (wrong model).

## Behaviour

The success path works. When any step fails, the `catch` rollback itself throws `ReferenceError`, so the client gets a generic 500 instead of the original error, and nothing is rolled back.

## Fix

`newConversion` is declared outside the `try`, and the cleanup deletes from `ConversionNumber` (it targeted `AirtimeConverter`, the wrong model). Tests: `tests/unit/converter-fixes.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

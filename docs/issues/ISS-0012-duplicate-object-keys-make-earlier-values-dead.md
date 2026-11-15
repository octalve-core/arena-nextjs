# ISS-0012 — Duplicate object keys make earlier values dead

Severity: Low · Status: Open (preserved from legacy)
Affects: referral e-mail flow, `education-pin` and `use-case` models
Where: `electricity/electricity.controller.ts:633` (`data`), `models/education-pin.model.ts:9` (`type`), `models/use-case.model.ts:174` (`referralBonus`)

## What is wrong

The same key appears twice in one literal.

## Behaviour

`education-pin.type` is effectively an `ObjectId` ref (the earlier required `String` is discarded); the others keep the last value. Behaviour is stable but the intent is unclear.

## Suggested fix

Decide which definition is intended and delete the other.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

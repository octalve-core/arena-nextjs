# ISS-0006 — Feedback create uses `ErrorResponse` without importing it

Severity: Low · Status: Fixed
Affects: `POST /api/v1/feedback`
Where: `src/server/modules/feedback/feedback.controller.ts:53`

## What is wrong

The `catch` block calls `ErrorResponse`, which this module never imports.

## Behaviour

If sending the notification e-mail fails, the error handler itself throws `ReferenceError` instead of returning the 400.

## Fix

`ErrorResponse` is imported, so a failing mail send is answered with a 400 and nothing is saved. Tests: `tests/unit/feedback-fixes.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

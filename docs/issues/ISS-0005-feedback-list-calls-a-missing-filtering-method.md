# ISS-0005 — Feedback list calls `APIfeatures.filtering()`, which does not exist

Severity: Medium · Status: Fixed
Affects: `GET /api/v1/feedback` (agents)
Where: `src/server/modules/feedback/feedback.controller.ts:80`; class in `src/server/lib/api-helpers.ts`

## What is wrong

`APIfeatures` only defines `sorting()` and `paginating()`.

## Behaviour

`TypeError: ...filtering is not a function`; the agent's feedback list fails.

## Fix

The call to a `filtering()` method that `APIfeatures` never had is removed; the list sorts (newest first) and paginates like every other list. (The admin list has no UI; the client only POSTs from the contact page.) Tests: `tests/unit/feedback-fixes.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

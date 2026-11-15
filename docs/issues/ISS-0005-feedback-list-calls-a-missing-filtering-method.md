# ISS-0005 — Feedback list calls `APIfeatures.filtering()`, which does not exist

Severity: Medium · Status: Open (preserved from legacy)
Affects: `GET /api/v1/feedback` (agents)
Where: `src/server/modules/feedback/feedback.controller.ts:80`; class in `src/server/lib/api-helpers.ts`

## What is wrong

`APIfeatures` only defines `sorting()` and `paginating()`.

## Behaviour

`TypeError: ...filtering is not a function`; the agent's feedback list fails.

## Suggested fix

Implement `filtering()` (or remove the call).

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

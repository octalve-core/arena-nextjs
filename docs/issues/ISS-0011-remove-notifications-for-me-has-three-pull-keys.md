# ISS-0011 — `deleteNotificationsForMe` repeats `$pull`; only the last applies

Severity: Medium · Status: Fixed
Affects: `PUT /api/v1/notification/remove-for-me`
Where: `src/server/modules/notification/notification.controller.ts:310` and `:312`

## What is wrong

One object literal contains `$pull` three times (`recipients`, `isRead`, `isDeliveredTo`); in JavaScript the last key wins.

## Behaviour

Only `isDeliveredTo` is pulled; `recipients` and `isRead` are never updated.

## Fix

One `$pull` holding `recipients`, `isRead` and `isDeliveredTo`. Tests: `tests/unit/notification-fixes.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

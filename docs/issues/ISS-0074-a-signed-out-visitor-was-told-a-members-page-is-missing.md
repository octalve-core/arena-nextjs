# ISS-0074 — a signed-out visitor was told a members' page is missing

Severity: Low · Status: Fixed
Affects: every page for signed-in people (`/dashboard`, `/transactions`, `/users` ...)
Where: `src/client/shell/PageRender.tsx`, `src/client/shell/pageName.ts`

## What was wrong

Signed out, the app looked a page up among the public ones only, so `/dashboard` answered "Oh No! Something is gone missing."

## Fix

A visitor with no session on a page that exists for signed-in people is sent to `/login`. An address that is no page still shows the error page. A session that has run out still leads to the home page, as before.

## Tests

`tests/unit/screen-texts.test.ts`, `e2e/walkthrough.spec.ts`.

## How it was found

The gap check of 2026-12-23.

# ISS-0088 — every page waited for Google's font server

Severity: Medium · Status: Fixed
Affects: every page
Where: `src/app/layout.tsx`, `src/client/styles`, `src/shared/csp.ts`

## What was wrong

Each page asked `fonts.googleapis.com` for ten stylesheets before it could be shown. When that server was slow, so was the app: the sign-in page once took 140 seconds to open. Google also learned the address of every visitor. Most of the nine font families were never shown, because every element is set in Nunito or Lexend.

## Fix

The app serves its own fonts (`@fontsource`), and only those it shows. Text appears at once in the device's font until they are there. The content security policy no longer allows Google's font servers.

## Tests

`tests/unit/csp.test.ts`; the landing page test in `e2e/walkthrough.spec.ts` fails if a page asks for a font or stylesheet elsewhere.

## How it was found

A browser test ran out of time on 2026-12-28 while it waited for the fonts.

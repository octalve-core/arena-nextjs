# ISS-0091 — an error showed a green tick half of the time

Severity: Low · Status: Fixed
Affects: every error dialog, a refused payment included
Where: `src/client/shell/Routes.tsx`

## What was wrong

The picture in the "Error" dialog (`icons8-cancel.gif`, taken over from the old site) is an animation that goes back and forth between a red cross and a green tick. Whoever glanced at a refused purchase at the wrong moment saw a tick.

## Fix

A red cross that stays one. The picture is deleted.

## Tests

`e2e/authenticated.spec.ts` has a sign-in refused and checks that the dialog holds no picture; the same test runs the accessibility check with the dialog open.

## How it was found

In the video of the full walkthrough of 2026-12-28.

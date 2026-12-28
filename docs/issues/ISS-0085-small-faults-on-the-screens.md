# ISS-0085 — small faults on the screens

Severity: Low · Status: Fixed
Affects: various pages
Where: `src/client`

## What was wrong, and is fixed

- The sign-up page promised a password rule that is not the one checked.
- Dates in the lists were written month first (12/24/2026); they are day first now.
- Some titles were wrong or clumsy, such as "All Referred User".
- On wide screens text was cut off without a "…" (this was left over from ISS-0078).
- "₦" could end up on a line of its own.
- Some empty lists said nothing at all: conversion history, commissions, data bonus, wallet funding.
- An education product without a picture showed a broken one.
- On a tablet the dashboard's calendar ran out of its panel.
- The converter's columns were out of line with their headings.
- The printed receipt said "Reciept"; the menu's "Refer a friend" was explained as "Settings".

## Tests

axe and the page tours in `e2e/authenticated.spec.ts`, which also measures the calendar.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.

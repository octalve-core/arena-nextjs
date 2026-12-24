# ISS-0075 — customer pages were titled "'s profile", with no name

Severity: Low · Status: Fixed
Affects: `/users/profile/:id`, `/users/purchase/:id`, `/users/wallet/:id`
Where: `src/client/agent/users/`, `customerTitle` in `src/client/lib/person.ts`

## What was wrong

The title took the name only from `?name=` in the address. Opened any other way (a bookmark, a typed address) it read "'s profile".

## Fix

The name comes from the loaded customer, then from the address; with neither the title is "Customer profile".

## Tests

`tests/unit/screen-texts.test.ts`, `e2e/authenticated.spec.ts`.

## How it was found

The gap check of 2026-12-23.

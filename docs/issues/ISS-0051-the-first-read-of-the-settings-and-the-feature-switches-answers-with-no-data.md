# ISS-0051 — the first read of the commission settings and of the feature switches answers with no data

Severity: Low · Status: Fixed
Affects: `GET /api/v1/settings` and `GET /api/v1/usecase` (the first call on a database that has neither record)
Where: `src/server/modules/settings/settings.routes.ts` and `src/server/modules/usecase/usecase.routes.ts`, the `GET` handlers

## What is wrong

Both handlers read the list of records, and when it is empty they create the default record; they then answer with `list[0]`, which is the list as it was **before** the default was made, so it is `undefined`. The record exists afterwards, and every later call is right.

## Behaviour

On a fresh database the first person to open a page that reads the settings or the switches (any signed-in person, not only an agent) gets `{}` instead of the defaults. Screens that read a value from it show nothing or fall back; the first read of the day after a database reset shows blank prices or switches until the page is reloaded.

(Related and not part of this issue: two simultaneous first reads may each create a default record, because the check and the create are separate steps. The code takes the first record it finds, so the extra one is harmless but untidy.)

## Suggested fix

Answer with the record that was just created (`newSet` / `newUseCase`), or create the defaults when the application first starts. Change the two `LEGACY (ISS-0051)` assertions in `tests/integration/site-content.test.ts` with the fix.

## How it was found

Writing the tests for the settings and the feature switches before moving them to repositories.

## Fixed in

Branch `fix/security-and-legacy-issues` (pull request into `dev`). Both `GET` handlers answer the record they just created (`newSet` / `newUseCase`) instead of the empty list's first element. `tests/integration/site-content.test.ts` asserts the defaults on the very first read.

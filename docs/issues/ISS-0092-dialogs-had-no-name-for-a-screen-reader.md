# ISS-0092 — dialogs had no name for a screen reader

Severity: Low · Status: Fixed
Affects: every dialog
Where: `src/client/components/DefaultHeader.tsx` (`ModalComponents`)

## What was wrong

A screen reader announced each dialog as just "dialog", because nothing connected it to its title. The title was also a level 5 heading straight after a level 1 or 2.

## Fix

The title names the dialog and is a level 2 heading. It looks the same as before.

## Tests

The browser test for ISS-0091 runs the accessibility check with the error dialog open.

## How it was found

That check was the first to run while a dialog was open.

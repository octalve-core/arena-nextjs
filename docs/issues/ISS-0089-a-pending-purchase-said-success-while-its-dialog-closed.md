# ISS-0089 — a pending purchase said "Success" while its dialog closed

Severity: Low · Status: Fixed
Affects: every purchase the provider has not confirmed
Where: `src/client/components/DefaultHeader.tsx` (`ModalComponents`)

## What was wrong

A purchase nobody has confirmed yet gets a dialog titled "Pending". Closing it cleared its data at once, while the dialog was still fading out, and without data it is the "Success" dialog, confetti included. So the last thing the customer saw was "Success". Other dialogs lost their text in the same way while they closed.

## Fix

A dialog keeps what it says until it is gone.

## Tests

`e2e/authenticated.spec.ts` buys airtime that stays pending and reads everything the dialog says from the click on "close" until it is gone.

## How it was found

The full walkthrough of 2026-12-28 stopped there: it found two dialogs fading out at the same time. Its checks now wait for all of them.

# ISS-0093 — some rows and tiles reacted to the mouse only

Severity: Low · Status: Fixed
Affects: people who use a keyboard
Where: price lists, transaction and wallet lists, the wallet page, password boxes, the menu and the back arrow

## What was wrong

About 40 places put `onClick` on a `div`, `span`, `p` or a bare icon. The Tab key does not reach them, so for example a row in the price list could not be opened, and a password could not be shown, without a mouse. The accessibility check does not report this.

## Fix

- A row or tile that holds no other control is now one button: `pressable` in `src/client/lib/pressable.ts`.
- A row that also holds a checkbox or buttons cannot be a button itself. A click anywhere on it still opens it (`rowPress`), and its number is a button that does the same (`RowButton`).
- Icons and single words (the password eye, copy, the back arrow, "Remove picture") are real buttons with a name.
- The links of the unused landing pages have an address (`src/client/components/scroll-link.tsx`).
- `tests/unit/keyboard-access.test.ts` fails when a page gets a new place like this. The "without a mouse" tests in `e2e/authenticated.spec.ts` use only the keyboard.

The eye on the page for a new password now means the same as on the sign-in page; it was the other way round.

## Not changed

No dialog closes with Escape. Each has a button for that, which the keyboard reaches.

## How it was found

While fixing ISS-0090.

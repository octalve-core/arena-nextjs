# ISS-0081 — the referral link on the page had a stray `$` in it

Severity: Low · Status: Fixed
Affects: `/wallets/referral`
Where: `src/client/components/Referral.tsx`

## What was wrong

The link written on the page had a `$` in front of the code (`?referral=$CODE`), so a friend who got it by hand came with a code that does not exist. The copy button gave the right link. Somebody without a code was shown a link without one, and the button copied one that ended in "undefined".

## Fix

The page shows the link that the button copies, and only to somebody who has a code.

## Tests

None of its own; the page is in the browser tours.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.

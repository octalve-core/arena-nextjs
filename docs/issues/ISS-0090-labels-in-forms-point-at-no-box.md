# ISS-0090 — labels in forms point at no box

Severity: Low · Status: Open
Affects: most forms, mostly those in dialogs: buying, wallets, controls, adding a transaction
Where: `src/client/components`, `src/client/agent` (17 files, 101 labels)

## What is wrong

A label's `htmlFor` names a box that has no such `id` (`htmlFor="Newtwork"` beside `id="network"`). A click on the label does nothing, and a screen reader does not say what the box is for. ISS-0079 corrected the forms that are on a page from the start; the accessibility check does not open dialogs, so it did not see these.

## Fix

Not made yet: give each box an `id` of its own and let its label name it, then have the browser tests run the accessibility check with the dialogs open.

## How it was found

While writing the browser test for ISS-0089.

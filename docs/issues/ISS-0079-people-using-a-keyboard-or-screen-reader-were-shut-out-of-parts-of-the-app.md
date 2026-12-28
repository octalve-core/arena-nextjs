# ISS-0079 — people using a keyboard or a screen reader were shut out of parts of the app

Severity: Medium · Status: Fixed
Affects: every page
Where: `src/client/components`, `src/client/guest`, `src/client/styles`

## What was wrong

- Nothing showed where the Tab key was: `*:focus` had its outline removed.
- The button that opens the menu on a phone, and the tiles that switch a list between today, this month and all, were pictures or boxes that react to a click only.
- The menu stayed reachable with the Tab key while it was out of sight on a phone.
- Headings skipped levels, content lay outside any landmark, and boxes had labels that pointed at nothing (forgotten password, contact, accepting the terms).
- White text on the light red and green buttons, "pending", "EDIT", the active tab and the current page in the menu were too pale to read comfortably.

## Fix

Buttons and links are real ones with names, the pages have one `main`, headings in order and labels that belong to their boxes. A ring shows where the Tab key is; it does not appear for a mouse click. The red and green became darker (`#d42349`, `#08804f`), and so did the blue behind the current page in the menu (`#177ba4`).

## Tests

`e2e/accessibility.ts` runs axe on every page of the browser tests, and any fault fails the run. `e2e/authenticated.spec.ts` opens the phone menu with the keyboard and checks it while it is open; closed, it has no text to measure.

## Left

axe cannot measure text on a gradient. The pale text on the pink and purple tiles is unchanged: it is part of the design.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.

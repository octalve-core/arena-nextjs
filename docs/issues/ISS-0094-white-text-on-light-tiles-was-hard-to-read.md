# ISS-0094 — white text on light tiles was hard to read

Severity: Low · Status: Fixed
Affects: the dashboards and the tile menus
Where: the `linear-gradient` colours in `src/client`

## What was wrong

White text on the pink, light purple, light blue and light green ends of the tiles had a contrast of 1.9 to 4.3, below the 4.5 that small text needs. The accessibility check cannot judge text on a gradient, so it did not report this.

## Fix

Each of those colours is darker, with the same hue. `tests/unit/tile-colours.test.ts` fails when a tile gets a colour that its text cannot be read on.

## How it was found

The screenshots of the full walkthrough.

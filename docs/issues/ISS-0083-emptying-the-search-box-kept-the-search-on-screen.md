# ISS-0083 — emptying the search box with the keyboard kept the last search on screen

Severity: Low · Status: Fixed
Affects: all 13 lists with a search box
Where: `src/client/lib/useSearch.ts`

## What was wrong

The whole list came back only on the browser's `search` event, which fires for the box's X and for Enter, not when the text is deleted with Backspace. Each letter also sent a request, which counts towards the call limit (ISS-0038).

## Fix

One `useSearch` in place of 13 copies: an empty box shows the whole list again however it was emptied, and a search is sent once the typing pauses.

## Tests

`e2e/authenticated.spec.ts`.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.

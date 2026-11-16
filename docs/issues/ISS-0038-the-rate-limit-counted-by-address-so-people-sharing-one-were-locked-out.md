# ISS-0038 — The rate limit counted by address, so people sharing one address used up each other's calls

Severity: Medium · Status: Fixed
Affects: every signed-in page; the API
Where: `src/server/middleware/rate-limiter.ts`, `src/server/lib/rate-limit-key.ts`, `src/client/components/Products/index.tsx`

## What was wrong

The API answers 429 above 60, 120 or 300 calls a minute depending on the route group, counted per network address. Ordinary pages make 8 to 25 calls each (signing in makes 22), so one person moving between pages every few seconds could hit it ("Too many requests"), and everyone behind the same office or mobile address shared one count. The Products hub also asked for seven transaction histories it never showed, because every product page loads its own.

## Decision (owner, 2026-11-16)

Count per signed-in person (the address only for visitors, who stay strict), keep the limits, and remove duplicate loads.

## Fix

- A signed-in person counts as themselves: `rateLimitKey` reads the web token's person once its signature checks out; visitors, API keys and anything that does not verify count by address, so login, registration and code guessing are as limited as before and a made-up token gets no separate allowance. The limits and the `RateLimit-*` / `Retry-After` headers are unchanged. Tests: `tests/unit/rate-limiter.test.ts` (people sharing an address, visitors, forged and made-up tokens, one person on two devices); three mutations checked.
- The Products hub no longer preloads seven histories (7 calls each time it opens). The walkthrough now reports "Duplicate fetch" when one step asks twice for the same address; that is how the preload was found, and nothing else repeats at present.
- Not changed: signing in still preloads about twenty lists at once. They are different requests, not duplicates; making them load on demand is a larger change to what each page expects to find in the store, and is worth doing only with a measurement (a page's own load time) behind it.

## How it was found

Walkthrough pacing (WT-017): the run has to wait between pages to stay under the limit.

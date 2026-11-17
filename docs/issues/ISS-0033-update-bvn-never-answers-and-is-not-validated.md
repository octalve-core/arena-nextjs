# ISS-0033 — "Update BVN" never answers unless Monnify is set up for that person, and accepts anything as a BVN

Severity: Medium · Status: Fixed
Affects: `PUT /api/v1/user/updateBvn` (Settings > Update BVN)
Where: `src/server/modules/user/user.controller.ts` (`updateBvn`), `user.routes.ts`, `src/client/components/Settings.tsx` (`BVNAddForm`)

## What is wrong

1. **The request was never answered on most paths.** The handler answered only inside "the wallet has a Monnify reserved account, and Monnify is configured, and Monnify's login returned a token". For anyone else (no reserved account, Monnify not configured, Monnify unreachable) it fell off the end without responding, and nothing was saved. In Settings the "Update Bvn" button span until the request timed out.
2. **The BVN was not checked.** The route listed validators, but the handler never read their result; one of them was lost to a comma expression and another asked for a `:user` route parameter this route does not have. Any text was sent to Monnify and stored as the BVN.
3. It read the wallet through `user.wallet._id`, which throws when the user document has no wallet link.
4. The form showed "An error occurred." for the server's 500 "BVN Verification Failed", and kept an old success message next to a new error.

## Fix

- The handler checks the BVN itself (11 digits, spaces ignored) and refuses with this endpoint's `{ msg, param }` shape, which is what the form shows.
- With a Monnify reserved account the BVN is verified with Monnify and saved only if Monnify accepts it; when Monnify cannot be reached the answer is 500 "BVN Verification Failed". Without a reserved account it is saved as given. Every path answers.
- The wallet is found by user. The dead validators are removed from the route.
- The form shows the server's message whenever there is one.
- Test: `tests/unit/update-bvn.test.ts` (7 tests, mutation-checked).

## How it was found

Reading the Settings form for the walkthrough's customer-settings chapter: with no Monnify account in the walkthrough environment the form could never succeed.

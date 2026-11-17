# ISS-0034 — Several customer and agent account flows could not be completed from the screen

Severity: High · Status: Fixed
Affects: saving a profile, wallet-to-wallet transfer with a PIN, upgrade requests (asking and answering), the "Be informed" pop-up, the agent's Settings and Enabler tabs, any page under a second path level that loads settings, use cases or upgrade requests
Where: `src/client/store/Actions/AuthActions.ts`, `src/client/store/Reducer/{UseCaseReducer,SettingsReducer}.ts`, `src/client/components/Wallets/index.tsx`, `src/client/agent/users/upgrade.tsx`, `src/client/shell/Routes.tsx`, `src/client/components/Settings.tsx`, `src/server/modules/upgrade/upgrade.controller.ts`

## What is wrong

1. **Saving a profile always failed with "Route not found".** Settings > save sent `PUT /api/v1/user`; the API serves the profile at `PUT /api/v1/user/register`. Inherited from the legacy client.
2. **Five API calls used addresses without a leading slash** (`api/v1/usecase`, `api/v1/settings`, `api/v1/upgrade`). The legacy app had an absolute base URL, so they worked; here the API is same-origin with no base URL, so they resolve against the page's own path. On `/users/upgrade` the list asked for `/users/api/v1/upgrade` and never loaded: the agent could not see or answer upgrade requests. A porting regression.
3. **A customer with a transaction PIN could not transfer wallet to wallet.** The server requires the PIN once one is set; the Transfer dialog had no PIN field, so every transfer answered "Wallet transaction pin required".
4. **One customer's waiting upgrade request blocked every other customer.** The "you already have a pending request" check looked for any unanswered request for that privilege, not the caller's own.
5. **The agent could not approve a second request without reloading.** After an approval the "approve" button was left in its loading state (the wrong flag was reset), so it stayed disabled.
6. **The agent approved (and charged a fee) without seeing what was asked for.** The list showed the customer's current privilege but not the requested one, and the two requests of one customer were indistinguishable. The row's control was a clickable `<div>` with no name.
7. **The "Be informed" pop-up leaked across sign-ins.** Its list was copied into state that survived signing out, and "closed" was remembered for the tab, not the person: on a shared browser tab the next person could be shown the previous person's priority notices, or never be shown their own.
8. **Every label on the agent's Settings and Enabler tabs pointed at the first field.** All fields shared the id `Price`; clicking a label focused the wrong field and a screen reader read the wrong name. The Transfer form's labels pointed at ids that did not exist.

## Fix

- (1) The client sends the profile to `/api/v1/user/register`. Test: `tests/unit/update-profile.test.ts`.
- (2) The five addresses are absolute; `tests/unit/client-api-urls.test.ts` fails on any API address in the client that does not start with a slash.
- (3) The Transfer dialog shows a "Transaction pin" field when the sender has a PIN and refuses to send without four digits (`src/client/lib/transfer.ts`). Test: `tests/unit/client-rules.test.ts`.
- (4) The pending check is by user. Test: `tests/unit/upgrade-and-converter.test.ts` (one person's request does not block another; the same person cannot ask twice).
- (5, 6) Both loading flags are reset; the list has a "wants to be" column, the dialog title says what is requested, and the control is a named button.
- (7) The pop-up's list is derived from the store for the signed-in person (`src/client/lib/notices.ts`), and "shown" and "dismissed" are tied to that person. Test: `tests/unit/client-rules.test.ts`.
- (8) Each setting field has its own id (`src/client/components/setting-field.tsx`). Test: `tests/unit/setting-field.test.ts`.

All mutation-checked where a unit test exists; (5) and (6) are covered by the walkthrough (approve, then answer a second request).

## How it was found

Writing the walkthrough chapters for the customer's settings, wallet and upgrade requests: each step that a person could not complete was traced to its cause.

# ISS-0031 — Signing out resets several slices of the client store to another reducer's state, so the next session's first notification or FAQ fails silently

Severity: Medium · Status: Fixed
Affects: the agent's "send a notification" (Users > Manage User, and the Notification page) and "add FAQ" after signing out and in again; the success message and the airtime-PIN, upgrade and auth slices
Where: `src/client/store/Reducer/{UserReducer,StatReducer,UseCaseReducer,ErrorReducer,AirtimeReducer,AuthReducer}.ts`

## What is wrong

Several reducer files hold more than one reducer and share a single `initialState` name. On `LOGOUT` the second reducer in the file returned the **first** reducer's initial state:

| Slice                                   | Reset to                                        | Should be               |
| --------------------------------------- | ----------------------------------------------- | ----------------------- |
| `notifications` (`NotificationReducer`) | the users' state (no `outgoing`, no `incoming`) | its own `initialState2` |
| `faqs` (`FaqsReducer`)                  | the provider-stats state (no `data`)            | `init`                  |
| `upgrade` (`UpgradeReducer`)            | the use-case state                              | `initialState2`         |
| `success` (`SuccessReducer`)            | the error state                                 | `initialState2`         |
| `airtimes_pin` (`AirtimePinReducer`)    | the airtime state                               | `initialStatePin`       |

Separately, `AuthReducer`'s initial `token` is read from the browser's storage once, when the app loads, and signing out returned that same object, so `auth.token` kept the previous visit's token after the token had been removed from storage.

The visible failure: after signing out and signing in again, the agent opens Manage User, writes a notification and presses Send. The server accepts it (200), then the reducer's `[data, ...state.outgoing]` throws because `outgoing` is missing. `manageNotify` catches every error as a failed request, so no "Success" dialog appears, nothing is added to the list, and the Send button stays disabled with its spinner. The customer did get the notification; the agent is left looking at a stuck button and may send it again. Adding an FAQ fails the same way (`[data, ...state.data]`).

## Fix

- Each reducer resets to its own initial state; the signed-out `auth.token` is `null`.
- Adding a notification no longer assumes the list was loaded.
- Test: `tests/unit/logout-reset.test.ts` signs out against the real root reducer with leftovers in **every** slice and requires each to equal its own initial state, so a new reducer with the same slip fails it. Mutation-checked: each of the wrong resets, the stale token and the missing-list guard fails a test when put back.

## How it was found

The full walkthrough: the agent's second sign-in, then "Users: send the customer a message". The same chapter passed on its own (no earlier sign-out), so the failure depended on the earlier steps. The browser log the harness now keeps (`browser.log`) showed `POST /api/v1/notification` answered 200 and then `TypeError: (intermediate value) is not iterable` in the reducer.

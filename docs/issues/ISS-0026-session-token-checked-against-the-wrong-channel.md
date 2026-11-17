# ISS-0026 — A signed-in user can be locked out of every save ("active on another device") because login and later requests use different session channels

Severity: High · Status: Fixed
Affects: every `POST`/`PUT`/`PATCH`/`DELETE` made from the web app after a second sign-in
Where: `src/client/store/Config.ts` (client), `src/server/middleware/auth.ts` (`verifyToken`, the single-device check), `src/server/modules/user/user.controller.ts` (login and token refresh)

## What is wrong

The server keeps one session token per user **per channel** and rejects a write whose token is not the latest one for that channel. The channel comes from the `frontend-source` request header: `webuser`, `app`, or `auth` when the header is missing.

The web app only set that header once a token existed (`SetAuthToken`), so:

1. The **login** request had no header, and the new token was stored under channel `auth`.
2. Every request **after** login sent `frontend-source: webuser` and was checked against the `webuser` record, a different one.
3. A `webuser` record was created whenever a login or a token refresh happened while the header was still set (a second sign-in in the same page session, or the refresh in `GET /user/register`). From then on a fresh sign-in updated `auth`, never `webuser`, so the stale `webuser` token no longer matched and every save answered `400 Unauthorized User, Your account is currently active on another device`. Reads (`GET`) are not checked, so the user could still look around but could not save anything.

For a person: sign in, sign out, sign in again, open a form, press Save, and the app claims they are signed in somewhere else.

## Fix

The browser now names its channel before sign-in: `SetDefaultHeaders` sets `frontend-source: webuser`, and `SetAuthToken` only adds or removes `Authorization`. The login request and all later requests agree, and the next login overwrites any stale `webuser` record. Test: `tests/unit/session-channel.test.ts` (fails on the old `Config.ts`).

## How it was found

The walkthrough's agent-products chapter pressed "add" on the agent's second sign-in and got the Error dialog instead of Success.

# ISS-0063 — a session outlived a password change, and a replaced one could still write

Severity: Medium · Status: Fixed
Affects: every signed-in request
Where: `src/server/middleware/auth.ts`, the JWT token repository

## What was wrong

- Changing or resetting a password left earlier tokens valid.
- A token replaced by a newer sign-in could still write, and renew itself, by naming another channel in `frontend-source`.

## Fix

Tokens carry the account's `token_version`, which goes up when the password changes. A token must be one of the person's current ones whatever channel it names. API keys and the `spikemobile` channel are treated as before.

## Tests

`account-security.test.ts`, `auth-middleware.test.ts`.

## How it was found

A security rescan, reproduced with tests before the fix.

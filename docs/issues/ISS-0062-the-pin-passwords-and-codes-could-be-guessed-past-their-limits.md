# ISS-0062 — the PIN, passwords and codes could be guessed past their limits

Severity: High · Status: Fixed
Affects: every purchase and transfer (PIN), sign-in, the e-mailed codes
Where: `src/server/lib/wallet-pin.ts`, `secret-gate.ts`, the login-attempt repository

## What was wrong

- The transaction PIN could be tried without limit, and the change-PIN form told whether a guess was the current PIN.
- Sign-ins and codes sent together were all checked before any was counted.

## Fix

Five wrong PINs lock the PIN for 15 minutes, the change-PIN form included. Every attempt is counted before the secret is checked.

## Tests

`account-security.test.ts`.

## How it was found

A security rescan, reproduced with tests before the fix.

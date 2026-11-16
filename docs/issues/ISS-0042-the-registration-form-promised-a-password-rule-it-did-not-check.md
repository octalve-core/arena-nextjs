# ISS-0042 — The registration form promised a password rule it did not check

Severity: Low · Status: Fixed
Affects: the Register page (`/register`)
Where: `src/client/guest/register.tsx`, `src/client/lib/password.ts`

## What was wrong

A password that failed the check was told it must contain "1 uppercase, 1 lowercase letter" as well as a number and a special character, but the code only checked for 8 characters, a number and a special character. Anyone reading the message would believe a rule existed that did not (and a person could be told off for a password the form would have accepted). The date-of-birth field also had the invalid input type `dob` (browsers treat it as text).

## Decision (owner, 2026-11-16)

Change the text to match the check ("it changes who can register" was the reason to ask: no one who could register before is refused now).

## Fix

- `passwordProblem()` and `PASSWORD_RULE` in `src/client/lib/password.ts` are the one place that holds the rule and the sentence; the form uses them.
- The date input is `type="text"` (the format is already checked by the form: `DD-MMM-YYYY`).
- Test: `tests/unit/client-rules.test.ts` (accepts any letter case with a number and a special character; refuses short, no number, no special character, empty; the sentence promises no letter case). Mutation check: dropping the special-character check fails it.

## Left

The server does not check password strength at all: registering through the API directly accepts any password. If a rule is wanted, it belongs on the server (`express-validator` on the register route) with this same sentence.

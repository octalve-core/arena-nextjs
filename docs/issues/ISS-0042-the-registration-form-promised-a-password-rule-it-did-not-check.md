# ISS-0042 — The registration form promised a password rule it did not check, and the API held a weaker one

Severity: Medium · Status: Fixed
Affects: the Register page (`/register`) and the API's register, reset-password and update-password
Where: `src/shared/password.ts`, `src/client/guest/register.tsx`, `src/server/modules/user/user.controller.ts`, `src/server/modules/user/user.routes.ts`

## What was wrong

A password that failed the check was told it must contain "1 uppercase, 1 lowercase letter" as well as a number and a special character, but the code only checked for 8 characters, a number and a special character. Anyone reading the message would believe a rule existed that did not (and a person could be told off for a password the form would have accepted). The date-of-birth field also had the invalid input type `dob` (browsers treat it as text).

## Decision (owner, 2026-11-16)

Change the text to match the check ("it changes who can register" was the reason to ask: no one who could register before is refused now).

## The API held a weaker rule, and repeated the password back

The API checked a number and a special character but accepted a password of **6** characters, so anyone calling it directly (or an old client) got in with a weaker password than the form allowed. Its error messages also began with the password the person had typed (`"<password>, Password length required..."`), putting a secret into the response and into any log of it.

## Fix

- One rule and one sentence in `src/shared/password.ts` (`passwordProblem`, `PASSWORD_RULE`): at least 8 characters, a number and a special character. The form, `register`, `reset-password` (the new password) and `update-password` all use it; each refusal is one error carrying the rule and never the password.
- Login is not changed: existing accounts keep their old passwords and must still be able to sign in.
- The date input is `type="text"` (the format is already checked by the form: `DD-MMM-YYYY`).
- Tests: `tests/unit/client-rules.test.ts` (the rule), `tests/unit/register-user.test.ts` (the API refuses too short, six characters, no number, no special character, never echoes the password; accepts any letter case). Mutation check: lowering the minimum to 6 fails both.

## Left

Nothing known. People whose password is shorter than 8 are not forced to change it; the rule applies the next time they set one.

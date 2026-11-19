# ISS-0056 — a query object worked as a code, and a reset code reactivated a suspended account

Severity: High · Status: Fixed
Affects: `POST /api/v1/user/otp` (activation), `POST /api/v1/user/reset-password` (reset with a code), and sign-in, reset-request and resend (their e-mail and telephone)
Where: `src/server/modules/user/user.controller.ts` (`confirmEmail2`, `validateResetOtp`) and `src/server/repositories/user.repository.ts`

## What was wrong

Three separate holes on endpoints open to anyone:

1. **A code that is an object is a query.** The routes checked that the code was "not empty" (`notEmpty()`), which an object passes, and the handler looked the code up with `findOne({ token: otp })`. A body of `{"otp": {"$ne": ""}, "password": "…"}` means "any person who has a code": the first account in the collection that was waiting for a password reset got the caller's password, and the first account waiting for activation was activated. No code needed.
2. **The activation endpoint accepted any code, including a reset code.** A customer whom an agent had **suspended** could ask for a password reset code (open to anyone with a verified e-mail), post it to `/user/otp`, and the account was switched back on (`status: true`).
3. **The reset endpoint accepted any code, including an activation code.**

The e-mail and telephone of sign-in, reset-request and resend were checked the same weak way: an object reached the database filter or crashed a middleware (a 500).

## Fix

- Every route check on a code, e-mail, telephone or password now also requires a string (`isString()` first).
- The repository is the second layer: `findByToken`, `findByEmail`, `findByTelephone` and `findForSignIn` answer nobody for anything that is not a non-empty string (an object, a number, an empty string, nothing).
- Activation looks only among accounts still waiting for their e-mail code (`isEmailVerified: false`) and reset only among accounts that asked for one (`isToReset: true`), so one code cannot be used on the other endpoint.
- A harmless fix on the way: the greeting in these e-mails said "Surname Surname"; it now says first name and surname.

## Tests

`tests/integration/public-code-endpoints.test.ts` drives the real dispatcher against MongoDB: eight kinds of object, array, number and boolean "codes" change nothing on either endpoint; a suspended account stays suspended when its reset code is posted to the activation endpoint (and can still reset its password with it); an activation code does nothing on the reset endpoint; the right code as a string still works; the lookups refuse non-text directly. Each guard was mutation-checked.

## How it was found

The route authorization audit (ISS-0054, ISS-0055) of every open endpoint.

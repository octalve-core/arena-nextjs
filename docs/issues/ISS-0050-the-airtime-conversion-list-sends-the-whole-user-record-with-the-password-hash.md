# ISS-0050 — the airtime conversion list sends the whole user record, password hash included

Severity: High · Status: Open
Affects: `GET /api/v1/airtime/converter` and `GET /api/v1/airtime/converter/:user` (the conversion history, for customers and agents)
Where: `src/server/repositories/airtime-converter.repository.ts`, `pageOf` (was `getConverterHistory` in `airtime-converter.controller`)

## What is wrong

The list fills in who asked with `populate("user")` and no field list. The user model hides nothing, so every conversion in the answer carries the **whole user record**: the password hash, BVN, referral code, status flags and whatever else the record holds.

## Behaviour

- A customer asking for their own history receives their own password hash and BVN in the answer (it is also kept in browser memory and may be logged by proxies and error tools).
- An agent asking for the list receives the same for **every customer who has converted airtime**.
- Other lists in the app name the fields they show (`"firstName lastName email telephone"`); this one and `declinedUpdate` (which answers with the declined conversion and its user) do not.

## Suggested fix

Populate only what the screens show (first and last name, e-mail, telephone, avatar) in `pageOf` and `findDetailed`, and add a test that the answer has no `password` or `bvn`. Also consider hiding `password` in the model (a `select: false`) so the next populate cannot leak it. Change the two `LEGACY (ISS-0050)` assertions in `tests/integration/airtime-converter-controller.test.ts` with the fix. Because hashes have been exposed to every person who has used the page, consider whether affected customers should be told to reset their passwords.

## How it was found

Writing the tests for the airtime converter before moving it to repositories; the assertion on the shape of the user in the answer showed the password field.

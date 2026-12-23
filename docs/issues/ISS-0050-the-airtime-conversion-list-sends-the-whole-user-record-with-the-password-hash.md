# ISS-0050 — the airtime conversion list sends the whole user record, password hash included

Severity: High · Status: Fixed
Affects: `GET /api/v1/airtime/converter` and `GET /api/v1/airtime/converter/:user` (the conversion history, for customers and agents)
Where: `src/server/repositories/airtime-converter.repository.ts`, `pageOf` (was `getConverterHistory` in `airtime-converter.controller`)

## What is wrong

The list fills in who asked with `populate("user")` and no field list. The user model hides nothing, so every conversion in the answer carries the **whole user record**: the password hash, BVN, referral code, status flags and whatever else the record holds.

## Behaviour

- A customer asking for their own history receives their own password hash and BVN in the answer (it is also kept in browser memory and may be logged by proxies and error tools).
- An agent asking for the list receives the same for **every customer who has converted airtime**.
- Other lists in the app name the fields they show (`"firstName lastName email telephone"`); this one and `declinedUpdate` (which answers with the declined conversion and its user) do not.

## Fixed in

Branch `fix/security-and-legacy-issues` (pull request into `dev`). Written so the fix and the audit below can be read without the code.

- `airtimeConverterRepository.pageOf` and `findDetailed` populate only `avatar lastName firstName email telephone` (the fields the other agent lists name; the conversion screens themselves show none of the person's fields, so nothing the UI reads is removed).
- **Systematic audit of every `populate(` and every place a user or wallet document can reach a response** (`src/server`): the converter was the only populate without a field list. The agent's customer lists, `suspend`, `switch privilege` and `reset` answers already excluded the password and the e-mail code; they now also exclude the BVN (`-password -token -bvn`: no screen reads it).
- **Defence in depth, in the models** (`toJSON` transforms, so the next populate someone writes without a list cannot leak): the User JSON never carries `password`, `token` (the e-mail confirmation / password-reset code) or `bvn`; the Wallet JSON says only whether a PIN is set (`wallet_pin: true | false`: an agent's customer list populates each wallet, and it used to carry the bcrypt hash of the 4-digit transaction PIN, which is recovered from the hash in moments); a saved Card's JSON never carries `card_cvv`. The code that checks a password or PIN reads the field from the document, not from its JSON, so sign-in, reset, change-password and PIN checks are unchanged (their tests pass untouched).
- **Secrets at rest and in logs, found by the same audit:** `deleteUser` stored the deleted person's whole record (password hash and e-mail code included) in the activity log; it now stores it without them. Five `console.log` calls wrote the e-mail confirmation / password-reset codes (`RegisterUser`, `resetPasswordUser`, `RegisterAgent`, `resendOtp`) and a freshly generated password (`resetActivities`) in clear text to the server log; they are removed (the codes and the password are delivered by e-mail only, and the in-app dev inbox in development).

Tests: `tests/integration/secrets-never-leave.test.ts` drives the real dispatcher as a customer and as an agent through about thirty screens and agent actions, with people who hold a real password hash, BVN, e-mail code, PIN hash, card CVV and API key, and asserts that no answer contains any of them (and that the conversion answers name exactly the five fields). The two `LEGACY (ISS-0050)` assertions in `tests/integration/airtime-converter-controller.test.ts` now assert the fixed behaviour; `user-admin.test.ts` asserts the deletion record holds no hash. Mutation checks (each fails at least one test): populate with no field list in `pageOf` / `findDetailed`, no User, Wallet or Card transform, the deletion record keeping the whole person.

**Owner decision still open:** hashes of every customer who ever used the conversion page (and every customer the agent screens listed, before this change, for the PIN hash) were sent to browsers and may sit in proxy or error-tool logs. Consider asking affected customers to reset their password and PIN.

## Suggested fix (as written when the issue was found)

Populate only what the screens show (first and last name, e-mail, telephone, avatar) in `pageOf` and `findDetailed`, and add a test that the answer has no `password` or `bvn`. Also consider hiding `password` in the model (a `select: false`) so the next populate cannot leak it. Change the two `LEGACY (ISS-0050)` assertions in `tests/integration/airtime-converter-controller.test.ts` with the fix. Because hashes have been exposed to every person who has used the page, consider whether affected customers should be told to reset their passwords.

## How it was found

Writing the tests for the airtime converter before moving it to repositories; the assertion on the shape of the user in the answer showed the password field.

# ISS-0054 — the developer endpoint answered 500 to a malformed header and could be guessed at

Severity: Medium · Status: Fixed
Affects: `POST /api/v1/user/register-agent` (the developer's own way to create an agent; guarded by `DevAuth`)
Where: `src/server/middleware/auth.ts`, `DevAuth`

## What was wrong

`DevAuth` read the developer's HTTP Basic pair with `new Buffer(token.split(" ")[1], "base64")`. An `Authorization` header with no space (a signed-in customer's own token is exactly that shape) made `Buffer` throw on `undefined`, and the catch answered **500** instead of 401. The pair was compared with `!==` (not constant time), a password containing a `:` was cut short by the `split(":")`, and nothing counted wrong pairs, so the developer password could be guessed at the mount's call rate (300 a minute per address). It failed closed when `DEV_USERNAME` / `DEV_PASSWORD` were unset only by accident (`x !== undefined` is always true).

## Fix

`DevAuth` fails closed on purpose: no credentials configured, no header, a header that is not `<scheme> <base64>`, or a wrong pair all answer 401; both halves are compared in constant time; the first colon splits the pair (so a password may contain one); wrong pairs are counted per address (5 in 5 minutes, then 429, as the setup and dev-tools gates do). The handler no longer receives the password in `req.user`.

Tests: `tests/integration/route-authorization.test.ts` ("the developer's endpoint": eleven malformed or wrong headers answer 401 and none 500; unconfigured credentials accept nothing, not even an empty pair; the sixth wrong try is 429 even with the right pair; the right pair reaches the handler's own validation). Mutation checks: restoring the throwing parse, removing the counter, and accepting an empty pair while unconfigured each fail the test.

## How it was found

The authorization audit (every route, anonymous and as a customer): the developer route was the only one a customer's token made answer 5xx.

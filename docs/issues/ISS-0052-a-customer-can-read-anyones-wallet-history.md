# ISS-0052 — a customer can read anyone's wallet history

Severity: High · Status: Fixed
Affects: `GET /api/v1/wallet?type=<bonus|commission|wallet|referral>&user=<id>`
Where: `src/server/modules/wallet/wallet.controller.ts`, `getWalletHistory`

## What is wrong

The same flaw as the transactions list in [ISS-0047](ISS-0047-a-customer-can-read-anyones-transactions-and-delete-other-peoples-pending-ones.md), found while auditing every query parameter that names a person. For a type other than `all`, the handler starts from the signed-in person's own id and then, when the request carries `user=<id>`, **replaces it with the id from the request**. Nothing checks who is asking. A customer who sends `?type=wallet&user=<someone's id>` receives that person's top-ups (amounts, balances before and after, references, descriptions and the device they used).

## Behaviour

Customer A reads customer B's wallet, bonus, commission or referral history by passing B's id. Ids are not secret (they appear in lists an agent shares and in support requests), but are not guessable either.

## Fix

Fixed in branch `fix/security-and-legacy-issues`. A person who is not an agent may name only themselves in `user`; naming somebody else is answered **403** ("Only an agent can list another person's wallet history"). An agent may name anyone, as before. No screen sends `user` to this list, so nothing the app shows changes.

Tests: `tests/integration/customer-access.test.ts` (real dispatcher: a customer is refused for every type, nothing of the other person is in the answer; their own list, with or without naming themselves, and an agent's, are unchanged). Mutation check: removing the refusal fails the test.

## How it was found

The `user` parameter audit that followed ISS-0047: every controller that reads a person from `req.query`, `req.body` or `req.params` was checked against its route's guards.

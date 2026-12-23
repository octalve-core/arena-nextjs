# ISS-0048 — two features that do nothing they promise: the agent's notification list and the API key upgrade

Severity: Medium · Status: Fixed
Affects: `GET /api/v1/notification/:id` (an agent reads what was sent to a person) and `PUT /api/v1/keys/...` (upgrade a key to reseller)
Where: `src/server/repositories/notification.repository.ts` (`pageForRecipient`, was in `notification.controller`) and `src/server/repositories/api-key.repository.ts` (`setPrivilege`, was in `keys.controller`)

## What is wrong

Both write or query a field that the record does not have. Mongoose ignores a field that is not in the schema, silently.

1. **The agent's notification list.** It asks for the notifications addressed to a person **and** `fromAdmin: true`. `fromAdmin` is not in the notification schema, and the database layer runs with `strictQuery`, so the condition is dropped. The list is every notification addressed to the person, whoever sent it (a customer's message to them included), not only what the agents sent.
2. **The API key upgrade.** It sets `privilege: "reseller"` on the person's key record. The key schema has no `privilege`, so nothing is stored. The page answers "Api key upgraded successfully" and the record is unchanged (only `updatedAt` moves). Nothing reads the field anywhere either, so it is also unclear what the upgrade was meant to do.

## Behaviour

- An agent opening a person's notification history sees messages that were not from an agent, and the list cannot tell them apart.
- A customer is told their API key was upgraded; it was not, and nothing depends on it.

## Suggested fix

- Decide what each was for. For the list, either add `fromAdmin` (set when an agent sends) or filter on the sender's privilege. For the upgrade, either add `privilege` to the key record and use it (for example to allow a reseller price list), or remove the page and the route.
- Change the two `LEGACY (ISS-0048)` tests (`tests/integration/notification-controller.test.ts`, `keys-controller.test.ts`) with the fix.

## How it was found

Writing the tests for the notification and API key modules before moving them to repositories. Same family as ISS-0046 (a field the code writes that the schema drops).

## Fixed in

Branch `fix/security-and-legacy-issues` (pull request into `dev`). **The agent's list:** `fromAdmin` is now a field of the notification schema (default `false`), set when an agent sends a notice by hand (`createNotify`) and on an agent's decision on an upgrade request; the agent's per-person list therefore shows only what agents sent to that person, newest first. Notices the system sends on its own (webhooks, withdrawals) are not marked. **The API key upgrade:** `upgradeUserApikey` was never routed and no screen calls it; a key is a reseller's because the PERSON's privilege is reseller or agent (that is what `UserAuth` checks), and that changes through the upgrade request, not through the key. The dead handler, `apiKeyRepository.setPrivilege` and their tests were removed. Tests: `notification-controller.test.ts` (the list, and `createNotify` marking by sender), `upgrade-request.test.ts` (the decision is marked).

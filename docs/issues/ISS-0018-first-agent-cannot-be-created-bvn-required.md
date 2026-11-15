# ISS-0018 — The first agent cannot be created on an empty database

Severity: High · Status: Fixed (with the setup wizard, [ADR 0012](../adr/0012-first-run-setup-wizard-creates-the-first-agent.md))
Affects: `POST /api/v1/user/register-agent`, and therefore every fresh install
Where: `src/server/models/user.model.ts` (`bvn`), `src/server/modules/user/user.controller.ts` (`RegisterAgent`)

## What is wrong

`bvn` became `required` on the `User` model, but `RegisterAgent` still builds the agent without one, so `save()` fails validation (`bvn`) and the endpoint answers 500. Existing deployments are unaffected only because their agent was created before the field was required. A new database has no way to get an admin.

## Behaviour

Confirmed by validating the exact document `RegisterAgent` builds: `INVALID: bvn`.

## Fix

`bvn` is required unless `privilege === "agent"`. The unique index is unchanged, so at most one agent can lack a BVN (the first-run agent); agents created later by switching a user already have one. Unit test: `tests/unit/setup.test.ts`.

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

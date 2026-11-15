# 0012 — A first-run setup wizard creates the site's first agent

Status: Proposed
Decided by: implementation, to make a fresh install usable without developer access · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The only way to create the first agent (the site's admin) was `POST /api/v1/user/register-agent`, guarded by `DEV_USERNAME`/`DEV_PASSWORD` and unreachable from the UI, so a fresh database needed a developer with `curl`. It was also broken on an empty database: the `User` model requires `bvn` and `RegisterAgent` never sets one ([ISS-0018](../issues/ISS-0018-first-agent-cannot-be-created-bvn-required.md)), and it stored the guessable password `@Pass4019` until activation ([ISS-0019](../issues/ISS-0019-guessable-placeholder-password-and-math-random-pins.md)).

## Decision

- `GET /api/v1/setup` says whether setup is needed (no agent exists); `POST /api/v1/setup` creates the first agent through the existing `RegisterAgent` (activation PIN is e-mailed, activation e-mails the generated password: the legacy flow is unchanged).
- **Who may run it** (`src/server/lib/setup.ts`, fail closed): `SETUP_TOKEN` (>= 12 chars) typed into the wizard; or, on a developer machine with no token, nobody is asked; otherwise **disabled** with a message saying why. A fresh production deploy must never be claimable by whoever arrives first.
- Wrong tokens are compared in constant time and limited to 5 per IP per 5 minutes. An atomic `SetupLock` upsert means two simultaneous requests cannot both win; a failed attempt releases it.
- `bvn` is required for everyone except agents; the placeholder password is random; PINs and generated passwords use `crypto`, not `Math.random`.
- The wizard page is `/setup`, linked from the login page while setup is needed. `register-agent` stays for developers.

## Alternatives Considered

- **Seed script only:** not a product path; owners cannot run it.
- **Open wizard while no agent exists:** first-come-first-served ownership of a public deploy.

## Consequences

- Owners of a production install must set `SETUP_TOKEN` once (documented in DEPLOYMENT.md), then may remove it.
- **Revisit if:** the agent role is split into owner/staff, or e-mail is not available at install time.

## Enforced by

`tests/unit/setup.test.ts` (access policy, token, lock, failure release) and the walkthrough, which starts here on an empty database.

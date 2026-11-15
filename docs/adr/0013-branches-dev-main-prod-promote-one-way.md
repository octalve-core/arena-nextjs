# 0013 — Branches: dev, main and prod, promoted one way

Status: Accepted
Decided by: project owner · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The owner wants continuous delivery with a safe path to production: develop on `dev`, integrate on `main`, release from `prod`.

## Decision

| Branch | Purpose                                                | Receives from                     |
| ------ | ------------------------------------------------------ | --------------------------------- |
| `dev`  | Daily development. Every change lands here first.      | Feature branches / direct commits |
| `main` | Integration: what is about to be released. Staging.    | `dev` only, by pull request       |
| `prod` | Production. What is deployed is exactly what is on it. | `main` only, by pull request      |

- Promotion is **one way and continuous**: `dev` → `main` → `prod`. Nothing is committed to `main` or `prod` directly.
- A **hotfix** branches from `prod`, merges into `prod`, and is then merged back into `main` and `dev` the same day.
- CI (typecheck, format, lint, unit tests, production build, browser walkthrough, audit) runs on pushes and pull requests for all three; a promotion pull request must be green.
- Build-time configuration differs per branch's deployment (`NEXT_PUBLIC_*`, `APP_ENV`): production sets neither `APP_ENV` nor `DEV_TOOLS` ([ADR 0011](0011-dev-tools-are-gated-fail-closed-and-mail-goes-to-an-in-app-inbox.md)).

## Consequences

- GitHub branch protection (required checks, no direct pushes to `main`/`prod`) is a repository setting and must be enabled by an admin; CI alone cannot forbid a push.
- **Revisit if:** a separate staging environment is needed per pull request.

## Enforced by

`.github/workflows/ci.yml` (runs on `dev`, `main`, `prod` and their pull requests). Branch protection is configured on GitHub, outside this repository.

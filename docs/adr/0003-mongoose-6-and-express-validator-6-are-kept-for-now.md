# 0003 — Mongoose 6 and express-validator 6 are kept for now

Status: Proposed
Decided by: implementation (pending owner review) · Date: 2026-11-15
Recorded: 2026-11-15

## Context

The legacy code targets Mongoose 6 (plugins `mongoose-slug-updater` and `mongoose-autopopulate`, `findOneAndUpdate(..., { rawResult: true })` in the idempotency middleware) and express-validator 6, whose errors are `{ msg, param, location }`. express-validator 7 renames `param` to `path`, which the frontend reads.

## Decision

Stay on `mongoose@^6` and `express-validator@^6` for the port. Everything else was moved to current, audited versions (Next 16, React 19, axios 1.x, jsonwebtoken 9, nodemailer 10, cloudinary 2).

## Alternatives Considered

- **Mongoose 8 now:** plugin compatibility and subtle query semantics are unverified and there is no test net around the controllers.
- **express-validator 7 now:** changes the public error shape (`param` → `path`).

## Consequences

- `pnpm audit --prod` is clean today, but Mongoose 6 is end-of-life: it will stop receiving fixes.
- Upgrade is a planned, test-backed task, not part of the port.
- **Revisit if:** Immediately after controller-level contract tests exist (open-items), or if an advisory affects Mongoose 6.

## Enforced by

`package.json` pins; `pnpm audit --prod` in CI (`.github/workflows/ci.yml`).

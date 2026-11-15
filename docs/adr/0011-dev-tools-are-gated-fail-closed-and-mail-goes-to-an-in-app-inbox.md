# 0011 — Dev tools are gated fail-closed, and dev mail goes to an in-app inbox

Status: Proposed
Decided by: implementation, at the owner's request ("we might also need a dev email") · Date: 2026-11-15
Recorded: 2026-11-15

## Context

Registration with OTP, activation PINs, password resets and the agent's generated login all depend on e-mail. Without a mailbox none of that can be exercised by a person at a keyboard (or recorded in the walkthrough), and reading PINs from server logs would put secrets in logs.

## Decision

- **One gate**, `src/shared/dev-tools.ts` (`devToolsAccess`): `off` in production **always**; `open` on a developer machine (`APP_ENV=development`); on `staging` only with `DEV_TOOLS=true` **and** a non-empty `DEV_TOOLS_TOKEN` (`token` mode). `APP_ENV` is explicit; an unrecognised value means production. `NODE_ENV` is not used because `next start` forces it to `production`.
- **A mail transport `inbox`** (`src/server/lib/mailer.ts`, `MAIL_TRANSPORT`): chosen automatically only when Gmail credentials are absent **and** the gate is on. Choosing it where the gate is off throws. Mail is rendered from the real templates, stored as **plain text** (never HTML) in a 50-message in-process ring buffer, **one entry per recipient** so each address has a complete mailbox.
- **`GET/DELETE /api/v1/dev/email-inbox`** answers a plain 404 where the gate is off; `?to=<address>` filters one mailbox and `mailboxes` lists every address with its count. Staging needs `x-dev-tools-token` (constant-time compare, 5 wrong guesses per IP per 5 min); `DELETE` also refuses cross-origin requests (parsed `Origin`, not a substring test).
- **The widget** (`src/client/components/dev/DevEmailInbox.tsx`) is mounted by the root layout only when the gate is on **at build time**; the API re-checks at request time, so a stale build exposes nothing. It is labelled DEV, filters by mailbox, shows PINs and links, and renders bodies as text.

## Alternatives Considered

- **Mailhog/Mailpit container:** another process, another port, and not visible inside the recorded browser session.
- **`VERCEL_ENV !== "production"` as the gate:** true on every non-Vercel host, so a self-hosted production install would have the tools open.
- **Logging mail to the console:** puts PINs and passwords in logs.

## Consequences

- The inbox is per process: right for one long-lived server, not for serverless (see DEPLOYMENT.md).
- A walkthrough/staging **build** must set `APP_ENV` (and `DEV_TOOLS`/`DEV_TOOLS_TOKEN` on staging) so the widget is included; production builds set nothing and contain no widget.
- **Revisit if:** the app moves to serverless (the store must become shared) or a real mail sandbox is adopted.

## Enforced by

`tests/unit/dev-tools.test.ts` (all 1,344 environment combinations: production is never on), `tests/unit/dev-inbox.test.ts` (store, mailbox filter, transport choice, template to text), `tests/unit/dev-route.test.ts` (404 in production, token, rate limit, origin check).

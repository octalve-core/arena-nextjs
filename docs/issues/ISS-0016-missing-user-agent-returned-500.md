# ISS-0016 — Requests without a User-Agent returned 500

Severity: Medium · Status: Fixed in the port (deliberate deviation)
Affects: every route using `UserAuth` / `UserAuthNonNecessary`, notably `POST /api/v1/user/login`
Where: `src/server/middleware/auth.ts` (two `userAgent` reads)

## What is wrong

The device detector threw on `undefined` (`Cannot read properties of undefined (reading 'split')`). Browsers always send the header; API clients, health checks and some webhook senders may not.

## Behaviour

Fixed: `req.headers['user-agent'] || ''`. Found by the unit test `validates input ... reports {msg, param}`.

## Suggested fix

none (done)

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

# ISS-0017 — Signed-out visits to public pages bounced to `/`

Severity: Medium · Status: Fixed in the port (deliberate deviation)
Affects: `/forget-password`, `/activate`, `/about`, `/contact`, `/services`, ... by direct URL
Where: `src/client/shell/PageRender.tsx` (redirect effect)

## What is wrong

The initial session check (`GET /api/v1/user/register`) answers 401 for signed-out visitors, which set an error; the effect then redirected every page except `login`/`register` to `/`.

## Behaviour

Fixed: registered `guest/*` pages are exempt. Found by the browser walkthrough (`/forget-password mounts the form`).

## Suggested fix

none (done)

## How it was found

Static analysis from compiling the legacy JavaScript as TypeScript (see [ADR 0007](../adr/0007-legacy-bugs-are-preserved-and-marked-not-silently-fixed.md)), or by the automated walkthrough where noted. Lines that carry a `// @ts-expect-error LEGACY BUG` marker point back here; remove the marker when the line is fixed (the compiler enforces it).

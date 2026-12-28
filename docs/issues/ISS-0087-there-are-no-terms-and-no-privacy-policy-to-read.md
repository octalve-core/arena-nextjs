# ISS-0087 — there are no terms and no privacy policy to read

Severity: Medium · Status: Open
Affects: `/register`, `/login`
Where: `src/client/guest/register.tsx`, `src/client/guest/login.tsx`

## What is wrong

Both pages say "By continuing you accept our standard terms and conditions and our privacy policy", and signing up needs a tick for it. Neither text exists in the app, so there is nothing to read or link to. The legacy app is the same.

## Suggested fix

The owner supplies the two texts; then add a page for each and link them from both forms. The app stores BVNs, so this belongs before launch.

## How it was found

The full walkthrough of 2026-12-24 and the check of every page at three widths that followed it.

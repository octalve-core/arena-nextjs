# ISS-0039 — Pages nothing linked to: four were unfinished stubs, Education had no way in, and saving your own BVN again was refused

Severity: Medium · Status: Fixed (Recharge Cards stay provider-gated by design)
Affects: the Products hub, the agent's Controls, Settings > Update BVN, image uploads in tests
Where: `src/client/components/Products/index.tsx`, `src/client/agent/controls/index.tsx`, `src/server/modules/user/user.controller.ts`, `src/server/modules/file/file.routes.ts`

## What was wrong

1. **Education pins could not be reached.** The product page, its plans, PIN stock, purchase and validation all existed and worked, but the Products hub had no tile for it, so nothing linked to `/products/education`.
2. **Four routable pages were unfinished stubs**, listed by the walkthrough as "nothing leads here": `/bundles` (no server code behind it at all), `/products/data-pin` (the single word "Datapin"), `/controls/broadcasts` (invented figures: "Average Click 10%", "Total broadcasts 1900") and `/controls/tv-subscriptions` (buttons that do nothing). Linking them would have shown the agent fake numbers and dead buttons.
3. **Saving your own BVN again was refused** ("Bvn already exist"): the duplicate check did not exclude the person themselves.
4. Image uploads (profile picture, education plan pictures) could only reach Cloudinary; a test or demo had to send real uploads out of the machine.

## Decision (owner, 2026-11-16)

Restore entry points for what is real; delete the four stubs.

## Fix

- Products hub has an "Education pins" tile; the walkthrough buys WAEC pins as a customer and adds, reprices and withdraws plans as the agent (with pictures).
- The four stub pages, their registry entries and the commented-out links to them are deleted (the page registry and the docs are regenerated).
- The duplicate check ignores the caller (`_id: { $ne }`). Test: `tests/unit/update-bvn.test.ts` (mutation-checked).
- `CLOUDINARY_UPLOAD_PREFIX` (optional) points uploads at a stand-in; the walkthrough's mock provider answers upload and delete calls over HTTPS with a throwaway certificate that the app is told to trust (`NODE_EXTRA_CA_CERTS`), and serves the pictures back.
- **Recharge Cards** (airtime pins) stay as they are: the tile is drawn only for the Spike Mobile and Teetop Digital providers, a build-time choice that changes the branding of the whole app. Listed in `not-demonstrable.json` as provider-gated by design.

## Left

About a dozen endpoints no client code calls (feedback list, file destroy, keys webhook, resend-otp, some notification and transaction routes) have no screen. Wiring or deleting each needs a decision about the feature, not about a link: they stay listed with their evidence.

## How it was found

Walkthrough coverage matrix (WT-028).

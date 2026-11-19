# ISS-0055 — any signed-in person could delete any stored file

Severity: High · Status: Fixed
Affects: `POST /api/v1/file/destroy`
Where: `src/server/modules/file/file.routes.ts`, `removeFunction`

## What was wrong

The route needed only a signed-in person and deleted whatever Cloudinary public id the body named, with the site's own Cloudinary key. File ids are in every image URL (avatars, education pictures, the site's logo), so any customer could delete anyone's picture and the site's. No screen calls the route (the walkthrough lists it as "no client code calls it: wire it into a screen or delete the endpoint", WT-028).

## Fix

**Decision (conservative, owner to confirm):** agent-only at the route (`UserAgentAuth`), not removed, so the walkthrough's open question stays open and an agent keeps the tool. A customer is answered 403. Uploading (`POST /api/v1/file`, used for avatars) stays open to every signed-in person.

Tests: `tests/integration/route-authorization.test.ts` (the route is on no customer list, so a customer must get 403 from the agent guard). Mutation check: opening it again fails the test.

## How it was found

The authorization audit: enumerating every route and reading each handler behind a sign-in-only guard for what it lets one person do to another's data.

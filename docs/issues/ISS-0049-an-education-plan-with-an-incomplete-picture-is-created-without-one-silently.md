# ISS-0049 — an education plan with an incomplete picture is created without one, silently

Severity: Low · Status: Fixed
Affects: `POST /api/v1/education` (an agent adds an education plan)
Where: `src/server/modules/education/education.controller.ts`, `createEducationPlan` (with `dataValidationControl` in `user.controller.ts`)

## What is wrong

The agent sends the plan with a picture record (`id`, `url`, `format`, `type`). The route checks that `image`, `image.id` and `image.url` are there; `format` and `type` are checked only inside `dataValidationControl`, which collects its complaints into the `errArr` list and then **returns without saving the picture**. `createEducationPlan` does not look at `errArr` after that call, so it goes on: the plan is created, with no picture, and the answer is a success.

## Behaviour

An agent whose upload answer lacks `format` or `type` gets "Education plan successfully created" and a plan whose picture is missing. Nothing says the picture was refused. (`updateEducationPlan` has the same blind spot, but there a missing picture simply keeps the existing one.)

## Suggested fix

After `dataValidationControl`, answer 400 with the collected messages when `errArr` is not empty, in both the create and update handlers; add `image.format` and `image.type` to the route's checks. Change the `LEGACY (ISS-0049)` test in `tests/integration/education-plans.test.ts` with the fix.

## How it was found

Writing the tests for the education plans before moving them to repositories.

## Fixed in

Branch `fix/security-and-legacy-issues` (pull request into `dev`). The create route also checks `image.format` and `image.type`; `createEducationPlan` answers 400 with the collected reasons when the picture is incomplete and creates nothing; `updateEducationPlan` treats the picture as optional but refuses a new upload (an image sent without an `_id`) that is incomplete, and keeps the plan's picture when none is sent. Tests: `education-plans.test.ts` (four kinds of incomplete picture on create, an incomplete new picture on update, picture kept when none is sent).

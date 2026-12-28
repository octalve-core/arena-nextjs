# ISS-0090 — labels in forms pointed at no box

Severity: Low · Status: Fixed
Affects: most forms, mostly those in dialogs: buying, wallets, controls, adding a transaction
Where: `src/client/components`, `src/client/agent`

## What was wrong

81 labels named no box, or another one (`htmlFor="Newtwork"` beside `id="network"`). A click on such a label did nothing, and a screen reader did not say what the box was for. The first count, 101, included labels in code that is commented out.

The pictures to pick a network from, and the choices under "Switch privilege", reacted to a mouse click only, so nobody could buy airtime or data with the keyboard where networks have pictures.

## Fix

Each box has an `id` of its own and its label names it. The pictures and the choices are real buttons that say which one is chosen. The box to upload a picture has a name.

## Tests

- `tests/unit/form-labels.test.ts` reads every form in the code and fails if a label does not name the box that follows it.
- `e2e/authenticated.spec.ts` opens the forms for buying, for adding a transaction and four of the agent's, and runs the accessibility check on each. It also picks a network with the keyboard.

## How it was found

While writing the browser test for ISS-0089.

# ISS-0044 — a form could lose the last digit typed while it was checking the account

Severity: High · Status: Fixed
Affects: electricity bills, TV subscriptions, education (JAMB), the airtime-to-cash converter, wallet bank transfers and the agent's manual transactions (every form that checks a number as it is typed)
Where: `src/client/components/Products/electricity-bills.tsx` and the five other forms that use `useValidation` (`setState({ ...state, ... })` in their effects and `onChange` handlers)

## What is wrong

These forms keep their fields in one state object and wrote it back from a **copy taken when the component last rendered** (`setState({ ...state, user: null })`). The form starts checking the account (meter, smart card, bank account, JAMB ID) as soon as enough digits are typed, and when the check starts and when its answer arrives it writes the whole object back. If a key is typed between the render and that write, the write puts the older value back and the key is lost.

## Behaviour

Meter number `45012345678` typed at a normal speed: the check starts at the tenth digit, the eleventh digit is typed, then the "checking started" write puts the ten-digit number back. The field shows ten digits, the check runs for ten digits, and **the purchase is made for the wrong meter**. It showed up in the walkthrough twice in about six full runs (the payment was in the history with `4501234567`), which is how it was found.

For a purchase, the recipient is the one thing that cannot be wrong: electricity tokens and TV renewals go to whoever owns that number.

## Fix

Every `setState({ ...state, ... })` in those six files is now `setState(prev => ({ ...prev, ... }))`, so a write changes only the fields it names on the latest state (33 sites). `tests/unit/form-state.test.ts` fails if a form that uses the validation hook writes its state from a stale copy again.

## How it was found

The full walkthrough failed at "Electricity: the payment is in the history" on two different branches: the history showed the meter number one digit short and the server log showed one validation and one purchase with ten digits.

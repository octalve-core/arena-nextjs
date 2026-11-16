# ISS-0032 — The transaction details dialog stays open after the second and later actions

Severity: Low · Status: Fixed
Affects: the agent's "fail transaction", "validate transaction" and "delete transaction" in the transaction details dialog (Transactions, a customer's purchase history)
Where: `src/client/components/Transactions/index.tsx` (`TransactionDetails`), `src/client/store/Actions/GeneralAction.ts` (`manageTransaction`)

## What is wrong

The dialog closed itself through an effect watching the store's `isUpdated` / `isDeleted` flags and a local `submit` flag. Those flags are set by the first successful action and never reset, so from the second action on nothing changed, the effect did not run, and the dialog stayed open over the list showing the transaction as it was before the action (still offering "fail" and "validate" for a purchase that had just been settled). Pressing a button again would send the action a second time.

## Fix

`manageTransaction` now resolves `true` when the action worked and `false` when the server refused it (the refusal is still shown as an error dialog). The three buttons close the dialog from that result, so it closes after every successful action and stays, with its message, after a refusal. The effect and the sticky `submit` flag are gone. Test: `tests/unit/manage-transaction.test.ts` (mutation-checked: returning nothing on either path fails a test); the walkthrough covers the dialog itself (six actions in a row).

## How it was found

The walkthrough's agent chapter for pending and refused purchases: after "fail transaction" the next step's click on another row was blocked by the dialog that was still open.

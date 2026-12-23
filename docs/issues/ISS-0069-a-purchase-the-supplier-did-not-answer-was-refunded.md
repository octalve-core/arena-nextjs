# ISS-0069 — a purchase the supplier did not answer was refunded

Severity: High · Status: Fixed
Affects: every purchase (airtime, airtime PIN, data, cable, electricity, exam PIN)
Where: `src/server/services/purchase.service.ts`, `src/server/lib/provider-outcome.ts`

## What was wrong

Any error from the call to the supplier was treated as a refusal. When the supplier took the order and the answer was lost (dropped connection, timeout, gateway error), the customer was refunded and the purchase marked as failed, while the supplier could still deliver it. The call also had no timeout. The old API does the same.

## Behaviour now

| What happens                                                                   | Result                                              |
| ------------------------------------------------------------------------------ | --------------------------------------------------- |
| The supplier answers that it took the order                                    | recorded and the commission paid, as before         |
| The supplier refuses (4xx other than 408 and 409), or the order never left     | refunded, recorded as failed                        |
| No answer (waited for 45 s), a 5xx, a 408 or 409, or the answer not recordable | stays **pending**: charged, no commission, no bonus |

The buyer is told that the purchase is pending and not to buy it again. API callers get `code: 400`.

## What is left to the agent

- Nothing asks the supplier again. The agent finds out what happened and confirms or fails the purchase. Failing refunds it; confirming pays the commission.
- The supplier's webhook cannot settle it either: it matches on the supplier's reference, which was never received.
- A token or PIN that was in the lost answer is not on the record. It has to be fetched from the supplier.
- Confirming by hand pays no referral bonus.

## Tests

`purchase-safety.test.ts`, `provider-outcome.test.ts`, `purchase-services.test.ts`, `transactions-service.test.ts`. No real supplier was called.

## How it was found

The gap check of 2026-12-23, reproduced with a stand-in supplier that dropped the connection.

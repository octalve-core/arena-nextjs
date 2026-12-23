# 0016 — A purchase is recorded before the provider is asked, and no answer means pending

Status: Proposed
Decided by: (awaiting owner review) · Date: 2026-12-23
Recorded: 2026-12-23

## Context

The provider is called in the middle of a purchase, and no database transaction can cover its answer. Debiting first and writing afterwards lost records ([ISS-0070](../issues/ISS-0070-a-purchase-interrupted-half-way-took-the-money-and-left-no-record.md)), and refunding on any error gave money back for orders the provider had taken ([ISS-0069](../issues/ISS-0069-a-purchase-the-supplier-did-not-answer-was-refunded.md)). This narrows [ADR 0014](0014-money-stays-on-mongodb-with-transactions-postgres-spike-result.md), where a purchase was one unit of work.

## Decision

A live purchase is two units of work: the debit with its pending record, then the answer. Money goes back only when the provider is known not to have the order: it refused, or the request never left. Anything else stays pending, charged, with its commission unpaid, until a person or the provider settles it.

## Alternatives Considered

- **Refund on no answer:** the seller pays for whatever is delivered anyway.
- **Ask the provider for the order's status:** the right next step, but no status call is in use and we have not checked whether the provider offers one.

## Consequences

- A customer's money can be held until the agent acts. Watch `purchase.unconfirmed` in the logs.
- A lost token or PIN has to be fetched from the provider.
- **Revisit if:** the provider offers a status lookup by our reference.

## Enforced by

`tests/integration/purchase-safety.test.ts`, `tests/unit/provider-outcome.test.ts`, `tests/unit/purchase-services.test.ts`.

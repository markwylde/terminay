# ADR-0154: The host recovers session sources within a bounded budget, and each harness is live on its own

Status: accepted
Date: 2026-11-29

## Context

ADR-0025 put detection in one library inside one extension, with no timer there. One slow provider could hold the whole source past its start deadline, after which nothing started it again.

## Decision

1. The host owns recovery. A failed start is cancelled and fenced, then retried on a growing delay with a limited number of attempts (ADR-0028). Events that change the outcome re-arm the budget.
2. Starting a source means it is responsive, not caught up. Each harness becomes live on its own, and a source reports readiness as declared harness ids only.
3. Cancelling an attempt never waits for its teardown.

## Consequences

- One harness cannot take the others down, and a failed start usually heals without user action.
- Once the budget is spent, recovery waits for an event. Retrying without end would be a decision for the owner.
- ADR-0025 remains in force; extensions still own no timer.

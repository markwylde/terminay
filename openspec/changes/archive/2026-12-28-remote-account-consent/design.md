## Context

The server trusts a paired administrator for manual enrolment. Account enrolment delegates future decisions to devices holding that account's credentials.

## Goals / Non-Goals

Keep approval deliberate, local refusals binding and the existing one-account limit intact. No change to identity providers, exposure or manual pairing.

## Decisions

- Across the device/server boundary, negotiate the offer on the authenticated status read. Keep the two-field response for callers that do not request it. A separate operation spends a new ticket on a device peer and rechecks the server policy synchronously before saving. A stale offer cannot replace a decision or lift a revocation hold.
- Across the renderer/main boundary, Desktop owns a native confirmation like account deletion. Bind the choice to the current session and pinned identity. Trigger only from Add and a successful manual pair. Cancellation leaves the server undecided.
- Across the server/account boundary, retain eligibility, encrypted records and invite checks. Keep the operator code path where remote approval is unavailable.

## Risks / Trade-offs

A compromised full administrator can automate approval. A dialog protects people using Desktop from unintended grants, and cannot prove human intent to the server. Policy and device checks must therefore stand alone. Older clients and servers retain local approval.

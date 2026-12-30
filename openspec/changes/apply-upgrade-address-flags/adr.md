# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-30
- Change: apply-upgrade-address-flags

## In-Force ADR Context Reviewed

- ADR-0062 keeps address flags at the operator CLI boundary.
- ADR-0116 and ADR-0194 govern the service unit and terminal survival during a restart.
- ADR-0125 defines the install lock and release outcome.

## Repository-Level ADRs Created

No durable architecture decision is needed. The existing lock, release outcome, and service restart boundaries cover this change.

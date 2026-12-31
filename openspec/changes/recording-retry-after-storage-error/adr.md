# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-31
- Change: `recording-retry-after-storage-error`

## In-Force ADR Context Reviewed

- ADR-0011 keeps storage and project authorization at the server boundary.
- ADR-0044 keeps work on terminal output proportional to each event.
- ADR-0047 keeps recording controls on the server-backed workspace contract.
- ADR-0210 governs cast writer ownership, failure, and finalization.

## Repository-Level ADRs Created

None. The retry uses the existing ownership, storage, capture, and publication contracts.

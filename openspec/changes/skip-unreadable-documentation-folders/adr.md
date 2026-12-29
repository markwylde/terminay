# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Change: Skip unreadable Documentation folders

## In-Force ADR Context Reviewed

- ADR-0011 defines the filesystem trust boundary around the project root.
- ADR-0017 places file discovery on the server that owns the project, through the canonical project resolver.

## Repository-Level ADRs Created

The fix handles a directory listing failure within the existing project and catalog boundaries. It introduces no durable architectural decision.

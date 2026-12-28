# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-28
- Reviewer: Claude (Sonnet 5.6)
- Change: file-watch-follows-its-path

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - watches are re-added only in response to observed events, never on a timer.
- openspec/adr/0141-a-watched-root-that-goes-away-is-a-removal-and-lost-git-observation-re-arms-on-request.md - precedent that a lost watch is re-armed rather than lost for good.

- openspec/adr/0188-a-bot-container-is-current-only-on-the-current-bot-image.md - how the changed worker reaches existing containers.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix is local to the file source worker's watch bookkeeping.

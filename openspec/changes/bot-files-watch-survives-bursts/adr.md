# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (Opus 5.5)
- Change: bot-files-watch-survives-bursts

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - watching again is driven by an observed end, never a timer (decision 1); every re-opened watch is closed by whoever stops it, including one still being opened (decision 6). Decision 5 (damping watch-driven work) is unaffected: the Files stream already holds one unread change.
- openspec/adr/0141-a-watched-root-that-goes-away-is-a-removal-and-lost-git-observation-re-arms-on-request.md - precedent that a lost watch re-arms rather than being lost for good; this change follows it for bot Files and Memories.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Joining watch events and reporting watch ends are local to the bot files helper connection and keep its flow credit for every other message.

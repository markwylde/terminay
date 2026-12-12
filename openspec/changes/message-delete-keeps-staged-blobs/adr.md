# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude
- Change: message-delete-keeps-staged-blobs

## In-Force ADR Context Reviewed

- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - the durable message log and its server-owned attachment storage; this change keeps its staging guarantee on delete without changing the decision.
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - deleting a thread root also deletes its replies; their blobs follow the same rule.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change applies the existing rule that a staged upload is not pruned while its token is valid to the message-delete path.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-23
- Reviewer: Claude (agent), for markwylde
- Change: sse-reconnect-reset

## In-Force ADR Context Reviewed

- openspec/adr/0096-bot-trigger-sources-execute-in-the-owning-container.md - (proposed) sources stay in the bot's container; it sets no lifetime limit on reconnects.
- openspec/adr/0028-no-polling-without-owner-approval.md - a reconnect after a close is not a poll; consecutive retries stay bounded.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

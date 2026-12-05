# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (for Mark Wylde)
- Change: reply-bar-shows-each-replier

## In-Force ADR Context Reviewed

- ADR-0177 (bots post in another bot's log, recording `authorBotId`): this change reads that field when deriving the thread summary and does not alter it.
- The UI-review ADRs apply through the `terminay-ui` rules; the reply bar keeps its existing layout and tokens.

## Repository-Level ADRs Created

- None: adding a derived summary field introduces no durable architectural decision.

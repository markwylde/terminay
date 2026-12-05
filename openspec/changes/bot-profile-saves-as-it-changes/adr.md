# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (issue #891)
- Change: bot-profile-saves-as-it-changes

## In-Force ADR Context Reviewed

- openspec/adr/0172-bot-work-sessions-load-the-bots-own-agent-configuration.md - bot profile settings apply to sessions that start after a save; unchanged.
- openspec/adr/0099-a-bot-is-woken-by-its-own-failures-never-by-a-failures-failure.md - Investigate failures semantics; only how the switch saves changes.
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - existing autosave precedent; no conflict.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. Saving each setting as it changes is design-system rule 33, already followed by the Agent tab.

## Notes

- The shared per-bot save queue is a renderer implementation detail, recorded in design.md.

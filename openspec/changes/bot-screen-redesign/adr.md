# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for Mark Wylde)
- Change: bot-screen-redesign

## In-Force ADR Context Reviewed

Depth of review: ADRs 0001–0173 screened by title; the two below were re-read.

- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - the bot settings tab is one more device-local Home tab kind named by a descriptor, as automation and automation-edit are.
- openspec/adr/0075-management-lives-in-one-settings-surface.md - a bot's settings already live in Home, not the Settings window; moving them to their own Home tab keeps that.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change is renderer-only and crosses no host, server, or security boundary. The highest ADR sequence number in use is 0173.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-08
- Reviewer: Claude (agent), for markwylde
- Change: bots-in-command-bar-places

## In-Force ADR Context Reviewed

- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - a bot place opens the same typed Home tab descriptor the sidebar opens.
- openspec/adr/0181-a-servers-bot-order-is-its-store-order-and-a-reorder-names-every-bot.md - bot places tie-break in the store order `botEntries` already yields.
- openspec/adr/0174-the-ui-review-looks-at-the-running-app.md - the change is checked in the running app through the E2E suite and its screenshots.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Adding a result kind to the existing place search follows the established Command Bar pattern; it is not a new architectural commitment.

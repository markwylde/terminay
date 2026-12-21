# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude (Opus 5.5)
- Change: bot-workflows-shortcut

## In-Force ADR Context Reviewed

- openspec/adr/0221-workflows-are-one-list-and-each-has-an-owner.md - the shortcut opens the page scoped to workflows this bot owns; ownership is unchanged.
- openspec/adr/0228-a-workflow-is-deleted-with-its-owner.md - supersedes 0221 in part; deletion is unchanged, and the page still lists only what the bot owns.
- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - the row is the design system's `Row`.
- openspec/adr/0097-workflows-are-checklists-an-agent-drives-and-terminay-never-runs-a-step.md - unaffected: the shortcut only navigates.
- openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md - the page opens in the bot's existing settings tab on this device.
- openspec/adr/0225-nothing-caps-a-width.md - no width is set or capped.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Adding a navigation row is a presentation contract recorded in the specs, not an architectural decision.

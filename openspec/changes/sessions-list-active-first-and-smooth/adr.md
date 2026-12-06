# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Claude (agent)
- Change: sessions-list-active-first-and-smooth

## In-Force ADR Context Reviewed

- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - the Sessions tab is part of the server's bundled UI and reads through the existing bots protocol; no host or protocol change.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - bot change events and the projection re-read are unchanged; only how often the Sessions tab acts on them changes.
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - remember sessions stay out of the projection and the default list; the Remember filter orders them by the same active-first rule.
- openspec/adr/0157-ui-changes-are-reviewed-against-the-rules-by-a-read-only-model.md - the change touches UI, so the PR passes the UI rules review and `npm run check:ui` counts.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Ordering reuses the active-first rule of the "Active sessions pinned in recent sessions" requirement. The throttle, sticky selection and memoised rows are tactical renderer choices.

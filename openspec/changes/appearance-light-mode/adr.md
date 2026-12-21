# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-20
- Reviewer: Claude
- Change: appearance-light-mode

## In-Force ADR Context Reviewed

- openspec/adr/0038 (app-view sandbox) - app windows receive host theme variables; they now carry the resolved palette.
- openspec/adr/0115-settings-are-organised-by-the-place-that-stores-them.md - the appearance and light palette are device settings, shown under the device's place.
- openspec/adr/0126-status-colours-have-one-source.md - `--status-*` stay the one source; they alias design-system status tokens so they follow the appearance.
- openspec/adr/0137-the-workspace-admits-terminay-com-as-its-only-hosted-content-origin.md - What's New already takes `?theme=`; it is given the resolved appearance.
- openspec/adr/0156-shared-ui-comes-from-one-package-measured-against-written-rules.md - colours come from the design-system tokens; rule 2 is updated.
- openspec/adr/0159-management-windows-are-not-modal-and-dialogs-are.md and ADR-0166 (button-anchored popups) - in-page windows and joined popups keep their structure; only their palette follows the appearance.
- openspec/adr/0180 (bot banner kit) - the kit is given the resolved token values and colour scheme.
- openspec/adr/0225-nothing-caps-a-width.md - no width caps are introduced.

## Repository-Level ADRs Created

- openspec/adr/0226-one-appearance-chosen-by-data-tds-theme.md - one token set per theme, selected by `data-tds-theme`; the device-owned appearance drives it.

## Notes

The ADR records the durable token and propagation mechanism; the setting's UI is in the spec.

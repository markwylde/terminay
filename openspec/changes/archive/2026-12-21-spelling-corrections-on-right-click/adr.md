# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude (for Mark Wylde)
- Change: spelling-corrections-on-right-click

## In-Force ADR Context Reviewed

ADR titles from 0001 to 0227 were screened, and these were read or searched for menus, clipboard and session boundaries:

- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - renderer code is untrusted, so suggestions and the dictionary stay in the main process.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - a window keeps its session for life, which is what the dictionary belongs to.
- openspec/adr/0196-a-session-owns-its-permission-policy.md and 0038, 0042, 0137, 0180, 0197 - embedded pages keep their sandboxes; the menu grants them nothing.
- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - the menu's Paste raises the native paste event only and arms no clipboard grant.
- openspec/adr/0166-a-panel-a-button-opens-is-the-shared-popup-anchored-to-it.md - governs panels a button opens in the page, not this menu.
- openspec/adr/0226-one-appearance-chosen-by-data-tds-theme.md - native menus follow `nativeTheme`, which already takes the appearance setting.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Opening the menu in the main process keeps the existing boundary: the page gains no new host capability.

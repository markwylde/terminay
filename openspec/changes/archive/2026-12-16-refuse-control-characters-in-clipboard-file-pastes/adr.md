# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude
- Change: refuse-control-characters-in-clipboard-file-pastes

## In-Force ADR Context Reviewed

- openspec/adr/0113-dropped-files-are-a-streamed-scratch-write-on-the-terminals-own-server.md - routing of Local pastes (native paths) and remote pastes (uploads); unchanged, the Local route now refuses control characters as the upload route already does
- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - the paste reads stay gated by the host-seen paste grant; a refusal is a result value, and the server UI's browser-clipboard fallback stays denied
- openspec/adr/0164-desktop-clipboard-images-live-in-an-owner-only-folder-for-a-day.md - a Local clipboard image path is Desktop-chosen and is not checked
- openspec/adr/0190-an-inserted-path-is-quoted-for-the-shell-its-server-launched.md - copied file paths are still quoted with `quoteTerminalPath`; the control-character check runs before quoting

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change applies the #1015 rule for terminal drops to clipboard file pastes and moves the check into `@terminay/protocol` so both sides of the Desktop host boundary share it. The contract is recorded in the `terminal-workspace` spec.

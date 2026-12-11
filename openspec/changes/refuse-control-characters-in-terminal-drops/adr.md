# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude
- Change: refuse-control-characters-in-terminal-drops

## In-Force ADR Context Reviewed

- openspec/adr/0113-dropped-files-are-a-streamed-scratch-write-on-the-terminals-own-server.md - routing of native, path and uploaded drops; unchanged, the inserted server paths are now also checked for control characters
- openspec/adr/0190-an-inserted-path-is-quoted-for-the-shell-its-server-launched.md - every inserted path is still quoted with `quoteTerminalPath` for the terminal's reported quoting; the control-character check runs before quoting

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change brings terminal drops in line with the rule already applied by `getDroppedPath` and the upload path, and uses the existing paste route. The contract is recorded in the `terminal-workspace` spec.

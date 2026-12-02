# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-02
- Reviewer: Claude (Opus 5.5)
- Change: terminal-open-selected-path

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md: the client trust model; the grant adds a new, narrow read path that needs terminal write authority, recorded in ADR-0160.
- openspec/adr/0043-a-terminal-changes-project-by-retiring-its-identity.md: a terminal moving between projects retires its identity; grants it issued are released with it.
- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md: sibling connections can share a client id; grants are bound to the connection, as file drops are.
- openspec/adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md: a grant is not a folder; it gets its own field so folder-aware adapters cannot become a write path.
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md: the scope rule ADR-0160 adds a single read-only exception to; in-folder detection uses the same server-resolved roots.
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md: HTML previews of granted files stay in the same sandbox.
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md: unchanged; the command is not an MCP tool.
- openspec/adr/0113-dropped-files-are-a-streamed-scratch-write-on-the-terminals-own-server.md: dropped files are the main out-of-project target; `terminal.open-path` is authorised like the drop commands.

## Repository-Level ADRs Created

- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - out-of-project files are read only through a single-file, client-bound, read-only grant issued by the terminal's server.

## Notes

None.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-27
- Reviewer: Claude (for Mark Wylde)
- Change: mcp-install-keeps-config-symlink

## In-Force ADR Context Reviewed

- openspec/adr/0204-replacing-a-user-file-keeps-its-mode-and-uses-a-fixed-temporary-name.md - governs the server-core write helper; this extension keeps its own write path and still carries existing permissions.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - Terminay state files only; provider configs are not.

## Repository-Level ADRs Created

- None: no durable architectural decision is introduced by this fix.

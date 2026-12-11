# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (agent)
- Change: file-saves-keep-encoding

## In-Force ADR Context Reviewed

- openspec/adr/0195-a-server-file-save-checks-the-disk-it-replaces.md - saves still carry their base; the BOM is part of the draft sent before the disk check, which is unchanged
- openspec/adr/0193-document-text-in-a-command-travels-in-the-body.md - the draft text, with a leading U+FEFF when the file has a BOM, still travels UTF-8 encoded in the command body
- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - no server change; the fix stays in the renderer over the shared file surface
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - grant tabs read through the same gateway, get the same strict decoding and HEX fallback, and still cannot save
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - Documentation saves use the panel's own session directly, so they carry the draft's BOM themselves

## Repository-Level ADRs Created

- openspec/adr/0199-the-file-viewer-edits-only-strict-utf-8-and-keeps-a-bom-out-of-band.md - whole-file text is strict UTF-8, undecodable text is shown in HEX, and the BOM travels with the draft and is written back on every text save

## Notes

None.

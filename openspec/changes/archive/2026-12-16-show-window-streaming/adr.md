# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (issue #1290)
- Change: show-window-streaming

## In-Force ADR Context Reviewed

- openspec/adr/0037-mcp-apps-reach-terminals-through-a-terminay-gateway.md - app windows are server-owned records of one terminal session
- openspec/adr/0039-app-views-are-mirrored-from-the-controlling-client.md - the mirror reads the window policy; now without the document
- openspec/adr/0045-the-mcp-adapter-may-read-a-document-the-agent-names.md - adapter reads the file and the server never sees the path; its size bound is superseded in part
- openspec/adr/0046-window-attachments-are-an-unbounded-streamed-scratch-write.md - precedent for unbounded content in 256 KiB acknowledged parts
- openspec/adr/0031-mcp-authority-is-scope-times-user-permission-policy.md, openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - every operation is in a permission group; staging joins App windows unprompted
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - window records stay durable replaces; their cost with large documents is a recorded risk
- openspec/adr/0076-app-window-records-are-server-data-that-last-as-long-as-their-session.md - the record keeps the document; unchanged
- openspec/adr/0212-open-file-shows-a-file-outside-the-project-through-a-single-file-grant.md - supersedes ADR-0045 decision 4; unaffected

## Repository-Level ADRs Created

- openspec/adr/0213-window-content-has-no-size-limit-and-moves-in-parts.md - window content is unbounded and moves in parts on the control socket and the client protocol; supersedes ADR-0045's size bound

## Notes

- ADR-0045 is left unedited; ADR-0213 names the clause it supersedes.

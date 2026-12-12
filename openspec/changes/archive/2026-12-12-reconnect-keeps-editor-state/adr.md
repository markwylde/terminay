# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude (agent), for markwylde
- Change: reconnect-keeps-editor-state

## In-Force ADR Context Reviewed

- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - the projections live in the server-bundled UI; hosts stay protocol-blind.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - projections are refreshed from server answers, never a client copy that could drift; carrying state only until the next answer respects that.
- openspec/adr/0155-missing-agent-observation-is-unknown-not-working.md - same principle applied here: runs not yet read are unknown, not empty.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Carrying a renderer projection across a connection change is a local fix inside two hooks, within ADR-0059's read-through model.

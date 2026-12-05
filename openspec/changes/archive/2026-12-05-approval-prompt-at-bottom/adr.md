# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (for Mark Wylde)
- Change: approval-prompt-at-bottom

## In-Force ADR Context Reviewed

- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - in force (supersedes ADR-0068, which superseded ADR-0031); approvals stay server-owned and inline with the calling terminal; says nothing about where in the pane.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - partially supersedes ADR-0072 for bots; unaffected.
- openspec/adr/0011-security-trust-boundary-model.md - the renderer only displays approvals and submits decisions; unchanged.
- openspec/adr/0174-the-ui-review-looks-at-the-running-app.md - the UI review looks at the running app; the PR carries screenshots of the prompt in place.
- Every other ADR up to 0178 was screened by title only: the change moves one renderer row inside a terminal pane and crosses no host, server or security boundary.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The highest ADR sequence number in use is 0178. ADR-0031 and ADR-0068 are superseded and were read only as history.

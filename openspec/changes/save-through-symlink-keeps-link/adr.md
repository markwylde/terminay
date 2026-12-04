# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude
- Change: save-through-symlink-keeps-link

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the renderer gets no ambient privileged IPC; this change removes an unused any-path file IPC surface
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - server-side grant reads are untouched; this change affects only the Desktop local save

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Removes the unreachable Desktop file IPC handlers, including the defective save from issue #738. Specifies and tests that the live server file-session save keeps symlinks.

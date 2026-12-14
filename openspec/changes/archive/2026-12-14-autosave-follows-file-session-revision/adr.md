# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (Opus 5.5)
- Change: autosave-follows-file-session-revision

## In-Force ADR Context Reviewed

- openspec/adr/0205-the-server-evicts-idle-file-sessions-and-ends-them-with-their-project.md - sessions are shared per path and outlive a panel, which is why a reopened panel meets a session whose revision has moved on; the adapter already reopens an evicted session.
- openspec/adr/0206-rich-editor-reports-are-edits-only-after-an-editing-gesture.md - unchanged; autosave still starts only from an editing gesture.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Which client object holds a session's revisions is a component detail inside
the existing file-session contract, so it is recorded in design.md only.

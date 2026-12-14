## Why

A document that was autosaved, closed and opened again stops saving. The next
edit shows "Conflict — draft revision is stale", the file stays unsaved, and
Retry save sends the same stale revision, so the conflict never clears until
the app restarts (issue #1032).

The server keeps one file session per path for the life of the project
(ADR-0205), and that session's draft revision has moved on with every save. The
Document editor's autosave keeps a copy of the revision of its own, taken once
when the editor first renders. A reopened panel renders its editor before its
`files.open` answers, so that copy starts at 0 and every edit is refused.

## What Changes

- The Documentation panel's file session is the only holder of the draft and
  disk revisions a Document editor writes with. Autosave reads them from that
  session at each write instead of keeping its own copy, so a revision moved by
  any of the panel's own writes (an autosave, the panel's explicit save, Reload
  or Keep local) is the one the next autosave uses.
- The panel no longer opens the file session when Document view mounts; the
  first write opens it through the existing check that refuses another
  window's unsaved draft. The panel forgets its session when it leaves Document
  view or its client changes, so a Text-view save or reconnect never leaves it
  holding an old revision.
- Retry save writes at the session's current revision, and a successful retry
  turns automatic saving back on.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `documentation-sidebar-and-editor`: adds the requirement that autosave writes
  at the file session's current revision, so a reopened document, or one saved
  by the panel, keeps autosaving.

## Impact

- `src/components/file-viewer/DocumentationAutosaveController.ts`: drops its
  revision state; the session it drives supplies revisions.
- `src/components/file-viewer/DocumentationEditor.tsx`: no longer takes
  `draftRevision`/`diskRevision` props.
- `src/services/fileViewer/fileSessionGone.test.ts`: its source assertions on
  how the panel opens sessions follow the new shape.
- `src/components/file-viewer/FilePanel.tsx`: the autosave session edits and
  saves at the panel's session revisions; the mount-time open is removed and the
  session is forgotten outside Document view.
- Tests: `DocumentationAutosaveController.test.ts`, new
  `e2e/documentation-autosave-revision.spec.ts`.
- No protocol, server or security-boundary change.

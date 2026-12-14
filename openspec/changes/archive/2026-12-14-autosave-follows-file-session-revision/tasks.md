## 1. Reproduce

- [x] 1.1 Add `e2e/documentation-autosave-revision.spec.ts`: close/reopen-then-type (holding `files.open` until the editor is up) and save-shortcut-then-type, tagged `// @covers documentation-sidebar-and-editor: Autosave follows the file session's revision`. Verify: on unchanged code `npm run test:e2e -- e2e/documentation-autosave-revision.spec.ts` fails the reopen test with "Conflict — draft revision is stale".
- [x] 1.2 Add a Text-save-then-Document-edit test to the same spec. Verify: it runs in the 3.1 E2E run.

## 2. Single owner of revisions

- [x] 2.1 `DocumentationAutosaveController`: drop revision state and constructor revision arguments; `DocumentationAutosaveSession` is `edit(text)` / `save()`; `resolveConflict(kind, resolved)`; a successful save turns automatic saving back on. Verify: `DocumentationAutosaveController.test.ts` updated, with tests that a revision moved outside the controller is used by the next autosave and that a successful Retry (`flush`) resumes autosave, tagged for the requirement; run with `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types` after building server-core.
- [x] 2.2 `DocumentationEditor`: remove `draftRevision`/`diskRevision` props and pass-through; update the `resolveConflictRef` type. Verify: root `npx tsc --noEmit`.
- [x] 2.3 `FilePanel`: the autosave adapter edits/saves at `documentationSessionRef.current` revisions; remove the mount-time `files.open` effect; forget the session when leaving Document view or when file, client or project change; conflict banner calls `resolveConflict(kind, ok)` even without a session; stop passing revisions to the editor. Verify: `npx tsc --noEmit`, and `src/services/fileViewer/fileSessionGone.test.ts` updated to the new shape and passing under `npm run test:documentation`.

## 2b. Review fixes

- [x] 2.4 Adapter: a `revision_conflict` edit forgets the record and reopens once through the dirty-draft check; other refused writes forget the record; save goes to the session its edit used; opens record only if the panel has not forgotten its session since (epoch). Verify: `npx tsc --noEmit`, `npm run test:documentation`, E2E in 3.1.
- [x] 2.5 A refused open (unrecorded draft) raises the conflict banner; Reload/Keep local open the server session when the panel has no record; `resolveConflict(kind, false)` keeps the conflict. Verify: `fileSessionGone.test.ts` source assertions and the controller test for a refused choice.

## 3. Verify

- [x] 3.1 Run `npm run test:e2e -- e2e/documentation-autosave-revision.spec.ts e2e/documentation-sidebar-editor.spec.ts e2e/documentation-open-does-not-save.spec.ts e2e/file-viewer-save-typing.spec.ts` on the fix and record before/after output. Verify: all pass.
- [x] 3.2 Sync the delta into `openspec/specs/documentation-sidebar-and-editor/spec.md` (spec-coverage reads main specs). Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 3.3 Run `npm run lint`, `npx tsc --noEmit`, `npm run test:documentation`, `openspec validate autosave-follows-file-session-revision` and `openspec validate --specs`. Verify: all pass (`openspec validate --all` failures in unrelated changes are noted, not fixed).

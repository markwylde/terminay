## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/file-save-external-change.test.mjs`: open through `ServerFileAdapter` on real disk, rewrite externally, save; verified by it failing on unchanged code because the save overwrote the rewrite and reported success

## 2. Server session disk check

- [x] 2.1 Add `expectedDiskState` to `SaveOptions`/`FileSaveRequest` and parse it in `saveRequest`; verified by an adapter test sending it through `operations()`
- [x] 2.2 In `FileSession.save()`, stat before `atomicWrite`; refuse with `save_precondition` and mark conflict when the fresh state differs from the declared base, or from the recorded state (or an unresolved conflict) when none is declared; rebase when it equals the declared base; verified by the 1.1 tests and a first-save-after-rewrite test passing
- [x] 2.3 On stat failure, refuse with `save_precondition` carrying the cause and leave the session unchanged; verified by a unit test with a throwing `stat` and an `EACCES` cause reaching `serializeSave` as a thrown storage failure
- [x] 2.4 Restat after a successful write and record it; keep a draft applied during the save dirty; verified by consecutive-saves and edit-during-save tests
- [x] 2.5 Keep local edits then save succeeds; a second rewrite after Keep local edits refuses; verified by tests in the 1.1 file
- [x] 2.6 Add `FileSession.refreshFromDisk()` applying only a real difference, deferring while a save is in flight; verified by own-save-echo and external-change unit tests
- [x] 2.7 Update existing tests whose fake storage disagrees with what they observe (`fileSession.test.mjs`, `file-service.test.mjs`, `file-multi-client.test.mjs`) so stat reports the observed disk; verified by those suites passing

## 3. Watch events drive sessions

- [x] 3.1 Add `ServerFileAdapter.observeWatchEvents(source)` matching serverId, projectId, folderId and `resource` or `resource/relatedResource`; returns an unsubscribe; verified by tests for dirty, clean, own-save echo, and other-folder isolation
- [x] 3.2 Connect it in `apps/terminay-server/src/cli.ts` and `electron/serverTerminalAuthority.ts`, release it on shutdown, and add opaque device/inode identity to both hosts' storage stat; verified by typecheck and the standalone test in 6.1

## 4. Client declares its base and shows the conflict

- [x] 4.1 `FileViewerClient.saveSession` sends optional `expectedDiskState`; verified by a client-core test of the payload
- [x] 4.2 `serverFileGateway.saveFile(path, payload, base?)` passes the base and throws `FileSaveConflictError` for `save_precondition`, a plain error for other refusals; verified by a gateway unit test
- [x] 4.3 `FilePanel`: Text/HEX and Document saves pass `FileInfo` size/mtime as the base; a conflict error sets the conflict banner; Keep local edits refreshes `FileInfo` from disk; verified by existing FilePanel/autosave tests plus typecheck

## 5. Review follow-ups

- [x] 5.1a Serialize saves; recheck open/pinned draft after the stat; drop refresh stats overtaken by a save or newer refresh; verified by overlapping-save, closed/pinned, and stale-refresh tests
- [x] 5.1b Fail closed after lost disk state; refuse a declared base over a same-stamp replacement; tag refusals with `details.reason`; verified by unit tests
- [x] 5.1c Match watch events against every folder/path a session was opened under; verified by a symlink alias test
- [x] 5.1d Hosts supply identity through `opaqueFileIdentity`; verified by the standalone test's token assertion
- [x] 5.1e Client: `reloadSession`/`keepLocalSession`; gateway reloads a refused session and reports `disk_unchecked` as a plain error; Document banner resolves the server session and autosave controller; `fileInfoRef` updated on save; kept-local base dropped on clean refresh/load; verified by client-core, gateway, and autosave tests plus typecheck

## 6. Verify

- [x] 6.1 Standalone server test (ADR-0192): `files.save` with a stale base after an external rewrite refuses and keeps the rewrite; verified by `apps/terminay-server` test run
- [x] 6.2 Build with `npx turbo run build --filter=@terminay/server-core...`, then run server-core, client-core, terminay-server and renderer suites with bounded `node --test`/vitest, plus lint and typecheck; verified by zero failures
- [x] 6.3 `openspec validate save-checks-the-disk --strict`; verified by a clean result (`--all` has unrelated pre-existing failures)

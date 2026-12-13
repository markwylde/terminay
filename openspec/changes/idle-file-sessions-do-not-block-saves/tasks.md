## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/file-session-lifecycle.test.mjs`, which saves 1025 distinct files through `ServerFileAdapter` the way the desktop gateway does (open, edit, save). Verify: on unchanged code it fails on the 1025th open with `file session limit reached` (`max: 1024`).

## 2. Server sessions

- [x] 2.1 Keep the adapter's session map in use order. When `open` needs a slot at the limit, evict the least recently used clean session, after the open's last await and after re-checking for a concurrent open of the same path. Make `remove()` drop a path mapping only when it names the removed record. Verify: lifecycle cases for the reproduction, dirty drafts surviving eviction, a recently read session outliving an idle one, an all-dirty table refusing, an evicted id answering `path_missing`, and two concurrent opens of one path sharing one session.
- [x] 2.2 Drop `diskBytes` in `FileSession.write()`. Verify: a `FileSession` case that applies a draft patch after a save counts one `readFile` from storage. The case fails if the bytes are kept.
- [x] 2.3 Add `FileSession.dispose()` and `ServerFileAdapter.releaseProject(projectId)` with a per-project release counter for opens in flight. Guard `write()` and `reload()` against a close or dispose during their awaits. Verify: cases for release with clean, dirty and folder sessions plus another project left intact, a save whose pre-save stat is pending at release, an open whose stat is pending at release, and a reload whose stat is pending at dispose that leaves the session closed.
- [x] 2.4 Call `releaseProject` from both hosts' project release (`apps/terminay-server/src/cli.ts`, `electron/serverTerminalAuthority.ts`). Verify: `apps/terminay-server/test/project-release-contract.test.mjs` asserts the standalone call, and the desktop close-project case in `scripts/server-terminal-authority-host-bookkeeping.test.mjs` opens a file session before `project.close` and checks that the session id is rejected afterwards.
- [x] 2.5 Prove the fix on a started standalone server (ADR-0192). Verify: a new `apps/terminay-server/test/standalone-file-session-limit.test.mjs` saves 1025 distinct files through `FileViewerClient` and every save succeeds.

## 3. Clients

- [x] 3.1 In `serverFileGateway.saveFile`, reload the session when `saveSession` throws as well as when it refuses, and rethrow. Verify: a case in `scripts/file-viewer-save-encoding.test.mjs` (which already drives the gateway over an in-memory server) makes `saveSession` throw and asserts that the session was reloaded and the error surfaced.
- [x] 3.2 Add `src/components/file-viewer/fileSessionGone.ts` (`isFileSessionGone`). In `FilePanel`, make the Documentation save and autosave edits reopen a gone session once, refusing when the reopened session is dirty, and make the banner's Keep local edits and Reload from disk tolerate a gone session. Verify: `src/components/file-viewer/fileSessionGone.test.ts` (wired into `test:documentation`) covers the predicate, and a source-shape case checks that each reopen refuses a dirty session. `npx tsc --noEmit` is clean.

## 4. Checks

- [x] 4.1 Sync the deltas into `openspec/specs/file-viewer/spec.md` and `openspec/specs/server-owned-workspace-state/spec.md`. Verify: `node scripts/spec-coverage.mjs` passes, with every new requirement named by an `@covers` tag.
- [ ] 4.2 Build server-core and run `npm run lint`, `npx tsc --noEmit`, the server-core suite, the touched script tests and the standalone tests, all with bounded `node --test --test-force-exit --test-timeout=120000`. Verify: all pass.
- [ ] 4.3 `openspec validate idle-file-sessions-do-not-block-saves` and `openspec validate --all`. Verify: the change is valid, and `--all` reports no failure this change introduced. Its existing failures come from other in-flight changes.

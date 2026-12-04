## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/durable-file-read-errors.test.mjs`: with `readFileSync` failing for one path (`EMFILE`, `EIO`, `EACCES`), and with a real `chmod 000` file, assert that secret, canonical and rebuildable loads move nothing aside, restore no `.previous`, queue no notice, report no rebuild and throw a read error carrying the original code. Verified by running `node --test --test-force-exit --test-timeout=120000 test/durable-file-read-errors.test.mjs` in `packages/server-core` on unchanged `main` after `npx turbo run build --filter=@terminay/server-core...`: all 13 tests fail because the file is moved aside (output recorded in the pull request).

## 2. Helper

- [x] 2.1 In `packages/server-core/src/durableFile.ts`, add `StateReadError` (`code: 'state_read_failed'`, `readCode`, `statePath`, `cause`, path-free message) and `isStateReadError`, export both, and make `readOptional` throw it for every error but `ENOENT`. Update the `readStateFileSync` doc comment (ADR-0173). Verified by the 1.1 test passing after a rebuild, asserting `isStateReadError` and `cause.code`.
- [x] 2.2 Add cases: a corrupt target whose `.previous` read fails (with and without `acceptFresh`) throws a `StateReadError` and moves nothing; `storageFailure` names a `StateReadError` whose cause is `EACCES`. Verified by both passing; the first fails on unchanged `main` (the target is moved aside with `acceptFresh`).

## 3. Callers

- [x] 3.1 Push enrolments: `PushEnrolmentStore` rethrows a `StateReadError` from `load`. Verified by `test/state-read-error-callers.test.mjs`: a store whose file cannot be read throws, and the file is unchanged.
- [x] 3.2 Provider vault: set `loaded` only after a successful load, so a read error fails the call and the next call loads again. Verified by `test/state-read-error-callers.test.mjs`: after a failed load, a put does not overwrite the scope file, and the next call reads the original binding.
- [x] 3.3 Recording roots (`recordingService/storage.ts`, `electron/recording/service.ts`): on a `StateReadError`, keep running but do not write the index during that run. Verified by `test/state-read-error-callers.test.mjs` for the server storage: with the index unreadable, constructing storage and registering a root leaves the index file unchanged. The Desktop service has the same guard; verified by `tsc`.
- [x] 3.4 Forge settings and worktree prompt preferences: rethrow a `StateReadError` from `load`. Verified by `test/state-read-error-callers.test.mjs`: the load rejects with it and the file is unchanged.
- [x] 3.5 Session-holder record: `readHolderRecord` rethrows a `StateReadError` instead of returning undefined. Verified by `test/state-read-error-callers.test.mjs`: the scan throws, the record is kept, and the next scan finds it.
- [x] 3.6 Headless vault: keep the original error as `cause` when rewrapping. Verified by `test/state-read-error-callers.test.mjs`: the rewrapped error's cause is the `StateReadError`.
- [x] 3.7 Desktop: `holdStartupStateError` holds a `StateReadError` as itself; the held map holds `Error`. Correct the doc comments in `electron/main.ts`, `electron/desktopStateFiles.ts`, `apps/terminay-server/src/remote/hostedHostKey.ts` and `packages/server-core/src/sessionHolder/tails.ts`. Verified by `npx tsc -p . --noEmit` and by a grep that no comment still says a read error resets these stores.

All six cases in `test/state-read-error-callers.test.mjs` fail with the caller fixes reverted and pass with them.

## 4. Specs and decisions

- [x] 4.1 Record ADR-0173 superseding ADR-0088 decision 2 in part, and list it in `openspec/adr/README.md`. Verified by the index row and `Supersedes:` field.
- [x] 4.2 Align the `durable-state-files` delta: corrupt content, not "unreadable", is moved aside. Verified by `grep -n unreadable openspec/changes/durable-state-files/specs/server-runtime-and-protocol/spec.md` returning nothing.

## 5. Checks

- [ ] 5.1 Verify the whole `packages/server-core` suite passes with `npm run test:ci` in that package, and `node --test --test-force-exit --test-timeout=120000 scripts/durable-desktop-state.test.mjs` passes.
- [ ] 5.2 Verify `npm run lint`, `npx tsc -p . --noEmit` and `openspec validate read-errors-are-not-corruption` pass, and `openspec validate --all` reports no new failure.

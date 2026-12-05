## 1. Reproduce

- [x] 1.1 Add a `node --test` regression to `scripts/file-viewer-performant.test.mjs` that saves a 220-byte-named file through `FileBufferService`. Verified: `node --test --test-force-exit --test-timeout=120000 --test-name-pattern="leaves no room" scripts/file-viewer-performant.test.mjs` fails on the unchanged code with `ENAMETOOLONG` naming the temporary path.

## 2. Fix

- [x] 2.1 In `electron/fileViewer/fileBufferService.ts`, build the temporary path as a fixed-length name (`` `.terminay-save-${randomUUID()}.tmp` ``) in the target's own directory instead of deriving it from the target file name. Verified: the reproduction test passes and the existing `*.tmp`-is-empty assertions still hold.

## 3. Verify

- [x] 3.1 Run the full suite: `npm run test:file-viewer-performant`. Verified: all tests pass.
- [x] 3.2 Confirm no other call site builds the save temporary name, and run `openspec validate --all`. Verified: no other site, validation passes.

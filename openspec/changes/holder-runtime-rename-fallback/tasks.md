## 1. Reproduce

- [x] 1.1 Add a test to `scripts/session-holder-runtime.test.mjs` that makes `renameSync` and `rmSync` fail with `EBUSY` for a damaged copy in use, and run it on the unchanged code. Verified: it fails with `EBUSY` thrown from the rename in `prepareHolderRuntime` (`electron/sessionHolderRuntime.ts:75`).

## 2. Fix

- [x] 2.1 In `prepareHolderRuntime`, set a damaged or incomplete copy aside under `<key>.corrupt-<time>-<hex>`; on any failure but `ENOENT`, reuse the first verified `<key>.alt-*` in sorted order or stage a new one; add `directory` to `HolderRuntime`. Verified: the fallback, reuse and reclaim assertions of the 1.1 test pass.
- [x] 2.2 Give `pruneHolderRuntimes` an optional `keepDirectory`, keep it, and catch a directory that will not delete; pass `runtime.directory` from `electron/main.ts`. Verified: the 1.1 test passes end to end and the existing prune tests still pass.
- [x] 2.3 Add tests: an incomplete or damaged sibling is not reused and is pruned once unused; a locked rename reported as `EPERM` also falls back; a locked canonical directory without its completion marker falls back; pruning a copy whose files will not delete does not throw. Verified: they pass.

## 3. Review fixes

- [x] 3.1 Never delete the destination before renaming the staged copy into place; on a failed fallback, use a verified sibling another server made. Verified: the race and fallback-failure tests pass, and fail with either guard removed.
- [x] 3.2 Spare `*.tmp` staging directories and current-build siblings younger than `PRUNE_GRACE_MS` from pruning. Verified: the grace test passes, and fails with the grace removed.
- [x] 3.3 Report `beside` on `main.holder-runtime.prepared`; update the doc comments that still describe a single copy per build. Verified: `npx tsc --noEmit -p tsconfig.json` passes.

## 4. Check

- [x] 4.1 Run `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/session-holder-runtime.test.mjs`, `npm run lint`, `npx tsc --noEmit -p tsconfig.json`, `openspec validate holder-runtime-rename-fallback` and `openspec validate --specs` (what CI runs). Verified: all pass. `openspec validate --all` reports the same 17 failing changes as `main`, none of them this one.

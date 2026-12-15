## 1. Reproduce

- [x] 1.1 Add node tests with a fake CacheStorage: three updates on one origin leave only the newest bundle cache (and other origins'), and a quota rejection on `cache.put` still launches. Verify: on unchanged code both fail (old caches kept; `QuotaExceededError` rejects `installAndPrepare`).

## 2. Implement

- [x] 2.1 `installAndPrepare` returns after verification and starts the store write through `Promise.resolve().then(...)` without awaiting it; `BrowserBundleLaunch.persisted` resolves `true`/`false` and never rejects. Verify: the quota test asserts `persisted === false`; a test with a never-settling store shows `installAndPrepare` resolves; a store that throws synchronously still launches; every existing test that reads the store after an install awaits `persisted`.
- [x] 2.2 `CacheStorageBrowserBundleStore.commit` prunes the origin's caches other than the active and incoming bundle before writing, deletes the previously active cache after the pointer moves, matches only `<prefix><bundle id>` names, and attempts every delete. Verify: tests for pruning across three updates with a lookalike origin and a non-namespace cache kept; a full origin with stale caches stores the new bundle; a rejecting `delete` still attempts the rest and reports `false`.
- [x] 2.3 Skip the write when the pointer already names the incoming bundle and its cache is complete, still pruning other bundles; rewrite an incomplete one; never delete anything when the pointer cannot be read; never publish a cache removed mid-write. Verify: tests for a re-launch under a full quota (writes nothing, reports `true`), a deleted active cache repaired by the next launch, a leftover cleared by re-launching the active bundle, an unreadable pointer deleting nothing, and a cache removed mid-write leaving the previous bundle active.
- [x] 2.4 `createBrowserSessionBundleHost` accepts no Cache Storage and uses the memory store; `src/remote/main.tsx` passes `globalThis.caches` only when defined. Verify: a test launches with no Cache Storage; `npx tsc -p tsconfig.json --noEmit` passes.
- [x] 2.5 Export the bundle id grammar from `@terminay/ui-bundle/archive`. Verify: the ui-bundle package builds and its tests pass.

## 3. Specs and checks

- [x] 3.1 Sync the delta into `openspec/specs/connections-and-client-hosts/spec.md` and add ADR-0209 to `openspec/adr/README.md`. Verify: `openspec validate connections-and-client-hosts --type spec` passes.
- [x] 3.2 Tag the new tests `// @covers connections-and-client-hosts: Session-origin bundle cache is best-effort and pruned`. Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 3.3 Build with `npx turbo run build --filter=@terminay/web...`, run `npm run lint`, typecheck, and the bounded `node --test --test-force-exit --test-timeout=120000` suites of `apps/terminay-web`, `packages/ui-bundle` and `apps/terminay-desktop/test/server-bundle-host.test.mjs`. Verify: all pass; `openspec validate --all` shows no failure beyond those on `origin/main`.
- [x] 3.4 The direct-browser bootstrap-failure E2E still shows the bundle-installation panel for an invalid archive. Verify: the CI E2E shards pass.

## 4. Archive

- [x] 4.1 After the pull request is merged, archive the change in its own pull request. Verify: `openspec validate --all --archived` shows this change valid.

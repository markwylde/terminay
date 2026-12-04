## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/settings-concurrency.test.mjs` with a slow-commit backend covering overlapping updates, racing expected revisions and a failed commit followed by a queued update. Verified: on unchanged code the first two tests fail (both updates commit revision 1; both racers succeed).

## 2. Serialize settings updates

- [x] 2.1 In `packages/server-core/src/settings/repository.ts`, add a private promise-chain queue (`then(work, work)`, with the tail swallowing rejections) and run the body of `apply()` through it. Keep command-id dedupe and the expected-revision check inside the serialized section, and add a comment recording the no-awaited-re-entrancy invariant. Verified: the overlapping-update, racing-revision and failed-commit tests pass.
- [x] 2.2 Add a test where two `set` calls with the same `commandId` run together: there is one commit and both get the same revision. Verified: the test passes.

## 3. Load once

- [x] 3.1 Make `load()` share one in-flight promise, cleared on failure, and set `current`/`loaded` only after a needed migration commit succeeds. Also run the success audit outside the failure branch and return the latest committed state from `load()`. Verified: a new test with two concurrent `load()` calls on legacy settings backs up and commits once, and both see the same revision. A failed migration commit leaves the repository unloaded, and the next `load()` retries. A failed success audit is not recorded as `ok: false`, and a load that finishes after an update returns the update's revision.

## 4. Regression

- [x] 4.1 Build with `npx turbo run build --filter=@terminay/server-core...`, then run `settings.test.mjs`, `settings-protocol.test.mjs` and `settings-concurrency.test.mjs` with `node --test --test-force-exit --test-timeout=120000`. Verified: all pass.
- [x] 4.2 Run the full server-core suite (`npm run test:ci -w @terminay/server-core`), `npm run lint` and the server-core typecheck. Verified: lint and typecheck clean. Locally every server-core failure is `EMFILE` from file watches (host inotify instances exhausted) and occurs on unchanged code too. Pull-request CI is the authoritative full run.
- [x] 4.3 Run `openspec validate --all`. Verified: no errors.

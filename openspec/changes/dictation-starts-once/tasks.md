## 1. Reproduce

- [x] 1.1 Add a test to `scripts/dictation-capture-lifecycle.test.mjs` that holds `getUserMedia` pending, calls `start()` twice, resolves both, then cancels and checks every opened track was stopped. Verified: on unchanged code it fails with "2 microphone stream(s) opened; every track must stop" (`[false, true]`).

## 2. Guard the start

- [x] 2.1 In `src/workspace/useDictationController.ts`, add a `startingRef`. Check it at the top of `startDictation` beside the "already recording" check (report "Dictation is already starting." and return). Set it just before the existing `try` and clear it in a `finally` on that `try/catch`. Extend the reproduction test to assert exactly one `getUserMedia` call and that the error text includes "Dictation is already starting.". Verified: the test passes.
- [x] 2.2 Add a test where `getUserMedia` rejects (permission denied), then a second `start()` calls `getUserMedia` again; and extend the existing disclosure and audio-context failure tests to assert a later `start()` calls `getUserMedia` again. Verified: the tests pass.

- [x] 2.3 Make `retry()` refuse with "Dictation is already starting." while `startingRef` is set, without clearing the failed overlay (code-review finding). Verified: a new test shows Retry during a pending start opens no second stream and reports the message.

## 3. Regression

- [x] 3.1 Run `node --test --test-force-exit --test-timeout=120000 scripts/dictation-capture-lifecycle.test.mjs scripts/task54-ai-dictation-authority.test.mjs`, `npm run lint` and `npx tsc --noEmit -p tsconfig.json`. Verified: the dictation lifecycle tests pass and lint is clean; tsc reports no errors in the changed files. The other failures (four task16/local-desktop ownership tests, tsc errors from unbuilt `@terminay/web`/`server-core` packages) occur identically on unchanged `main`.
- [x] 3.2 Run `openspec validate --all` and `openspec validate --all --archived`. Verified: this change is valid (`--strict`); the failures reported belong to other in-progress changes and occur on unchanged `main`.

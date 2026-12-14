## 1. Reproduce

- [x] 1.1 Add a test to `scripts/dictation-capture-lifecycle.test.mjs` that starts dictation, stops it so a transcription request is in flight, cancels, then resolves the provider with `{ text: 'rm -rf build' }`, asserting nothing reached `sendTerminalInput`, the exact request was cancelled, the abort signal was aborted, and no failure was reported. Verified on unchanged code by `node --test --test-force-exit --test-timeout=120000 --test-name-pattern="cancelling" scripts/dictation-capture-lifecycle.test.mjs`, which fails with `actual: [ { sessionId: 'session-a', input: 'rm -rf build' } ], expected: []`.

## 2. Fix

- [x] 2.1 In `src/workspace/useDictationController.ts`, add a per-recording `{ cancelled, requestId, abort }` token held in a ref; in `cancel()` mark the token, abort its signal, call `aiClient.cancel(requestId)`, stop the recorder, and empty `chunksRef`; in `onstop` return when cancelled at the top, after the audio-measurement await, at the top of the upload `try`, after `transcribe` resolves, and in the `catch`; pass `{ signal }` to `transcribe` and record the `requestId` from `capture.finish()`. Verified by 1.1 passing.

## 3. Scenario coverage

- [x] 3.1 Add a test that cancels while the recorder is still capturing with a MediaRecorder chunk captured, so the recording would otherwise fall through to an upload; assert the recorder was stopped, nothing was uploaded or typed, the microphone was released and no failure was reported. Verified on unchanged code by the 1.1 command, which fails with `actual: [ 'Dictation failed: The selected-server dictation request is unavailable.' ]`.
- [x] 3.2 Add a test that cancels while the captured blob is being measured (`measureDictationBlobAudio`), using a deferred `decodeAudioData`; assert nothing is uploaded or typed and no failure is reported. Verified on unchanged code by the 1.1 command, which fails with the same spurious failure.
- [x] 3.3 Tag the three tests with `// @covers dictation: Recording flow` and extend the shared test fixture's `getSettings` with `language` and `prompt` so the transcribe path is reachable.

## 4. Code-review follow-ups

- [x] 4.1 Empty `chunksRef` in `cancel()` and in the cancelled `onstop` early return, so a cancelled recording keeps no audio (a final `dataavailable` cannot leave it behind).
- [x] 4.2 Settle the token in a `finally`: clear its `requestId` and the ref (when it still holds it), so a later Cancel on a completed or failed overlay does not send a cancel for a request that already finished.
- [x] 4.3 Correct `design.md`: the `arrayBuffer` await is not guarded; an already-aborted signal makes `transcribe` reject before sending.
- [x] 4.4 Add `openspec/changes/dictation-cancel-during-transcription/.openspec.yaml` to match the other change folders.

## 5. Validation

- [x] 5.1 `openspec validate dictation-cancel-during-transcription --strict` reports valid; `openspec validate --all` shows no failure for this change (the 18 failures are pre-existing in unrelated in-progress changes).
- [x] 5.2 `node scripts/spec-coverage.mjs` exits 0.
- [x] 5.3 `timeout 900 npm run lint` exits 0; `timeout 900 npx tsc --noEmit` reports no error in `useDictationController.ts`; `timeout 300 node --test --test-force-exit --test-timeout=120000 scripts/dictation-capture-lifecycle.test.mjs` passes all 9 tests.

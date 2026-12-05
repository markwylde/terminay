## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/terminal-resume-behind-reply-limit.test.mjs`: over a real protocol connection, a display 256 KiB behind resumes three times (recovery, then two Retries). Verified: fails on unchanged code with `failed: response exceeded protocol limits` for all three.

## 2. Fix

- [x] 2.1 In `attach`, refuse with `presentation_unavailable` when the output since the requested position exceeds `maxInitialReplayBytes`. Verified by 1.1 passing: each resume is refused, and the fresh presentation that follows hydrates from a checkpoint and streams live output; a display 4 KiB behind still replays its exact missed bytes.

- [x] 2.2 Move the RecordingsClient end-to-end test from `packages/client-core/test/recordings.test.mjs` to `packages/server-core/test/recordings-client.test.mjs`. It imports server-core's build, which client-core cannot declare (server-core depends on client-core), so turbo could run it before server-core was built. Verified: passes in its new home, and the compatibility matrix names the new path.

## 3. Verify

- [x] 3.1 `npm test` in `packages/server-core` and `packages/client-core` pass.
- [x] 3.2 Root lint and typecheck pass.
- [x] 3.3 `openspec validate resume-refused-when-reply-cannot-carry-it` passes.

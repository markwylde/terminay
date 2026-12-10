## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/terminal-presentation-checkpoint-overflow.test.mjs`: 600 lines of 120-column truecolor half-blocks fed through `ingestOutput` in 64 KiB chunks with default limits, ignoring ingest rejections as the terminal service does; assert the session stays available, `readPresentation` returns the newest prompt, a fresh checkpoint fits `maxSnapshotBytes` and hydrates to the current screen, and after clearing a fresh checkpoint shows the cleared screen. Add a case where `prepare()` is the first to serialize the oversized state, and one where the screen alone exceeds a small `maxSnapshotBytes`. Verified: on unchanged code all fail (`unavailable` true, or `checkpoint_limit` from `prepare()`).

## 2. Fix

- [x] 2.1 In `presentationCheckpoint.ts`, add `serializeWithinLimit()`: all retained normal-buffer scrollback, then the 90 % estimate, then half, then 0 (at most four serializations; one when no scrollback is retained); `snapshot()` never throws. Verified: the reproduction tests pass.
- [x] 2.2 When even scrollback 0 exceeds the limit, keep the previous checkpoint, position, dimensions and tail, record `oversizedAt`, and make `snapshot()` (so output, resizes and `prepare()`) wait for another checkpoint interval of bytes or time; a retry probes the screen alone first. Verified: a test counts `serialize` calls across small output events, fresh attaches and a resize storm after a miss and sees none until the interval passes, then one; the screen-too-large tests recover after clearing.
- [x] 2.3 Cover the remaining scenarios. Verified by tests in the overflow file: tail overflow while the screen is too large makes `prepare()` fail with `checkpoint_unavailable` while `readPresentation()` and `bracketedPasteMode()` succeed, and clearing restores `prepare()`; an alternate-screen TUI with mouse tracking over oversized normal scrollback hydrates with the alternate screen and `?1003h`/`?1006h`; `restoreSession()` still invalidates a recovery larger than `maxSnapshotBytes`.
- [x] 2.4 Session holder. Verified: a `session-holder.test.mjs` case prints oversized truecolor output while detached, reattaches with protocol 3, gets no `presentationError`, a recovery state within `maxSnapshotBytes`, and restores it into a fresh authority showing the newest prompt.

## 3. Check

- [x] 3.1 `npx turbo run build --filter=@terminay/server-core...`, then `timeout 1200 npm run test:ci -w @terminay/server-core`, `npm run lint`, and `npm run typecheck -w @terminay/server-core`. Verified: all exit 0.
- [x] 3.2 `openspec validate oversized-checkpoint-stays-recoverable --strict` and `openspec validate --specs`; `openspec validate --all` reports no failure in this change. Verified: this change and all main specs valid.

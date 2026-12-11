## Why

After a burst of colourful output, such as an image drawn with truecolor half-blocks by chafa or timg (about 500 lines at 120 columns), a terminal can no longer be opened on another device or read by an agent: every fresh attach fails with `checkpoint_unavailable`, `read_terminal` fails, and clearing the screen does not bring it back (issue #1041). The terminal keeps running, but its presentation is lost until it is closed.

The checkpoint authority bounds scrollback by lines, not bytes. When the serialized state crosses the 2 MiB snapshot limit, `snapshot()` throws `checkpoint_limit`; the throw happens inside the session's parser queue, whose failure handler marks the session `unavailable`, and nothing ever clears that flag. The session holder uses the same authority and limits, so the poisoned state also survives a server restart.

## What Changes

- An oversized serialized state is not a session failure. When serializing the full retained scrollback exceeds the snapshot limit, the authority serializes again with less scrollback, the oldest rows going first, so the checkpoint always holds the current screen and as much recent history as fits.
- If even the screen alone does not fit, the authority keeps its previous checkpoint and tail and does not try again, whether for output, a resize or a fresh attach, until another checkpoint interval of output or time has passed. A later state that fits restores a current checkpoint. Only the existing tail-overflow rule can make fresh attaches unavailable meanwhile, and that recovers on its own at the next checkpoint that fits.
- `readPresentation` (`read_terminal`) and bracketed-paste reads keep working, since the emulator itself was never broken. A trimmed checkpoint still carries the alternate screen and terminal modes.
- The same applies to checkpoints taken by `prepare()` for a fresh attach and to the session holder, which shares the authority.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-stream-congestion-and-recovery`: adds "Checkpoint size is bounded without losing the terminal": an oversized serialized state gives up oldest scrollback first, keeps the prior checkpoint when even the screen does not fit, and never leaves a terminal permanently unavailable.

## Impact

- `packages/server-core/src/terminalService/presentationCheckpoint.ts` (`snapshot`, `prepare`).
- New `packages/server-core/test/terminal-presentation-checkpoint-overflow.test.mjs`; a session-holder case in `packages/server-core/test/session-holder.test.mjs`.
- No protocol, API, preload or UI change. No new dependency. Snapshot, tail and pin limits are unchanged.

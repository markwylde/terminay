## Why

Cancelling dictation while it is transcribing still types the transcript into the terminal. The overlay offers Cancel in its transcribing state, and the recording flow promises that Cancel discards the request and writes nothing. Instead `cancel()` only cancels the capture client and clears state; the `onstop` handler that is already awaiting `aiClient.transcribe(...)` keeps going, and when the provider answers it writes the text into the shell or agent prompt the user just cancelled. On a shell prompt that can run a command the user aborted. The provider request also keeps running on the server and still costs money.

## What Changes

- Cancel is honoured at every stage of a recording through a per-recording cancellation token that that recording's `onstop` handler checks.
- Cancelling a transcription in flight aborts the request through the AI client's cancel command and its abort signal, so no further provider work runs, and any answer is discarded before it can be written.
- Cancelling while still capturing stops the recorder, uploads nothing, and reports no failure.
- Cancel keeps its current surface: it closes the overlay. It does not add a new overlay state.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dictation`: the **Recording flow** requirement gains an explicit scenario for cancelling after capture has stopped while a transcription request is in flight.

## Impact

- `src/workspace/useDictationController.ts` — the per-recording cancel token, the AI request cancel/abort, and the `onstop` guards.
- `scripts/dictation-capture-lifecycle.test.mjs` — reproduction and regression tests.
- No protocol, server, settings, or preload change. The transcript still leaves the renderer only through the existing `sendTerminalInput` path, and the abort reuses the existing `AI_OPERATIONS.cancel` command that the sibling `DictationCaptureController` already uses.

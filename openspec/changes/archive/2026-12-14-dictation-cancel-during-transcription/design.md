## Context

`useDictationController` (`src/workspace/useDictationController.ts`) is the renderer-side recorder controller. `stop()` stops the `MediaRecorder`, and its `onstop` handler runs one async sequence: read the captured audio, `cleanup()`, build a WAV blob, `capture.append` / `capture.finish`, `await aiClient.transcribe(...)`, then `insertTranscript` → `sendTerminalInput`. `cancel()` cancels the `DictationCaptureClient`, nulls the server capture refs, calls `cleanup()` and clears the session. It has no way to stop an `onstop` sequence already in flight.

After `capture.finish` the capture client has been consumed, so the `serverCaptureRef.current === null` guard inside `onstop` no longer fires. Cancel during transcription therefore leaves the awaited `aiClient.transcribe(...)` to resolve and the transcript to be written into the terminal that was active at start. `cancel()` also never stops the recorder itself; it relies on `cleanup()` stopping the microphone tracks, which in a real `MediaRecorder` ends capture and fires `onstop`.

The sibling controller `src/components/DictationCaptureController.ts` already solves the same problem for its own flow: it keeps a cancelled status, aborts a request `AbortController` passed to `transcribe`, calls `client.cancel(requestId)`, stops the recorder, guards `finishRecording` after the transcribe await, and guards its `catch` with `isCancelled()`. This change brings `useDictationController` to the same contract.

In-force ADR context: ADR-0011 (explicit trust-boundary model) — renderer-side change; the privileged PTY write still goes through the existing `sendTerminalInput` path and the abort reuses the existing `AI_OPERATIONS.cancel` command, so no boundary moves. ADR-0057 (nothing written into a terminal is a secret) — unchanged. ADR-0142 (custom dictation TLS policy is request-local) — transport only, not affected. ADR-0182 (a program's terminal status reply is not input) — unrelated to dictation insertion.

## Goals / Non-Goals

**Goals:**

- Cancel before insertion always writes nothing, including after capture has stopped and transcription is in flight.
- Cancel aborts the in-flight provider request instead of only discarding its answer.
- Cancel never reports a spurious failure.

**Non-Goals:**

- Adding a `cancelled` overlay state. Cancel closes the overlay today, the overlay type has no `cancelled` status, and the spec's `cancelled` state is not implemented anywhere; the change keeps that surface.
- Changing the overlay's Cancel affordance or what a second dictation started while one is active does. `cleanup()` frees `mediaRecorderRef` before transcription, so a second start can begin while the first is still transcribing; the first recording's token is then no longer the one in the ref, so a later Cancel marks the second. That is the existing "Second dictation while one is active" concern, unchanged here.
- Unmount behaviour. The controller's `useEffect(() => cleanup, [cleanup])` runs `cleanup`, not `cancel`, so stopping the tracks on unmount can still let an in-flight transcription insert. Out of scope; it is the same class of bug but not the reported one.

## Decisions

**A per-recording cancellation token, not session state.** `session` is React state and is `null` after Cancel, but the `onstop` closure reads it asynchronously, and React state is not a reliable signal inside an async callback. A plain object `{ cancelled, requestId, abort }` created for each recording, stored in a ref and captured by that recording's `onstop` closure, can be checked synchronously. Alternative considered: test `hasTargetSession`/`getActiveSessionId` — rejected, that answers whether the terminal exists, not whether the user cancelled, and a new recording could reuse the same session id.

**Abort the request, mirroring the sibling controller.** The recording's token holds an `AbortController` passed to `transcribe` as `{ signal }` and the `requestId` from `capture.finish()`. `cancel()` aborts the signal and calls `aiClient.cancel(requestId)`. This stops server-side work and its cost, and the aborted call rejects, which the `catch` guard turns into a silent return. Alternative considered: discard the result only — rejected, it leaves the provider running and paying for a request the user cancelled.

**Guard at every resumption point.** A cancelled token returns at the top of the handler, after the audio-measurement await, at the top of the upload `try`, after `transcribe` resolves, and in the `catch`. The blob `arrayBuffer` await is not guarded: a Cancel during it still reaches `transcribe`, whose already-aborted signal rejects before any request is sent, and the `catch` guard then returns silently. The `catch` guard also covers an abort rejection, a missing capture client, and an empty transcript after Cancel, so none of them reaches `setErrorText`. Alternative considered: check only before `insertTranscript` — rejected, because a Cancel during an earlier await still falls through to the missing-capture guard and reports a spurious failure.

**Discard the audio and settle the token.** Cancel empties `chunksRef`, and the cancelled `onstop` clears it again in case a final `dataavailable` arrives, so a cancelled recording keeps no audio. When a recording settles, its handler clears its `requestId` and the ref if it still holds it, so a later Cancel on a completed or failed overlay does not send a cancel for a request that already finished.

**Stop the recorder in `cancel()`.** `cancel()` stops the `MediaRecorder` explicitly when it is still recording, instead of relying on `cleanup()` ending the tracks. That makes the cancellation deterministic, matches the sibling controller, and lets the `onstop` guard run rather than depending on track teardown timing.

**Clear the token on a fresh start.** Each `start` replaces the ref with a new token, so a stale token cannot be marked by a later Cancel and a new recording never inherits an old cancellation. The `onstop` closure keeps its own reference to the token it was created with.

## Risks / Trade-offs

- [Cancel during recording no longer surfaces the "request is unavailable" failure] → Intended: the user cancelled, so no failure is reported and nothing is written.
- [An in-flight provider request aborts mid-transcription] → Intended; the sibling controller already does this and the server's cancel command is the same one. Nothing is written.
- [A second start while transcribing cannot be cancelled by marking the first token] → Documented as out of scope above; it is the pre-existing second-dictation concern.

## Migration Plan

None. Renderer-only; takes effect on the next load.

## Open Questions

None.

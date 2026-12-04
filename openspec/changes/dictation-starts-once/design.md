## Context

`startDictation` (`src/workspace/useDictationController.ts`) returns early only
when `mediaRecorderRef.current?.state === 'recording'`. Between the call and
the moment the recorder starts, it awaits `getUserMedia` (which can wait on a
permission prompt for as long as the user takes) and `audioContext.resume()`.
A second call in that window passes the guard, opens its own stream and
assigns `streamRef.current`, overwriting the first stream. `cleanup()` stops
only `streamRef.current`, so the first stream's tracks are never stopped.

The reproduction test in `scripts/dictation-capture-lifecycle.test.mjs` holds
`getUserMedia` open, calls `start()` twice, resolves both, then cancels. On
unchanged code two streams open and the first track is never stopped.

## Goals / Non-Goals

**Goals:**

- At most one dictation start is in flight, so at most one microphone stream
  is opened per dictation.
- A start that fails or is refused releases the guard so dictation can be
  started again.

**Non-Goals:**

- Cancel during the microphone permission prompt.
- An "offer to cancel the first request" prompt for a second dictation.

## Decisions

- **A `startingRef` flag set at entry and cleared in `finally`.** It is
  checked at the top of `startDictation`, next to the existing "already
  recording" check, so a second press during a start never reaches the
  settings or terminal checks (no second `openSettings`, no overwritten error
  text). A call that sees it set reports "Dictation is already starting." and
  returns without touching any capture refs. It is set just before the
  existing `try`, and a `finally` on that same `try/catch` clears it, so every
  exit from setup releases it: success, an async failure, or a synchronous
  throw (unsupported server or browser, `MediaRecorder` construction). The
  `finally` runs after the catch's `cleanup()`. A ref is used, not
  state, because the check must see the value synchronously between two
  presses that land before React re-renders.
  - Alternative: stop any previous `streamRef` before assigning a new one.
    Rejected: it would still run two permission prompts and two setups, and the
    first start would go on to drive a recorder on a stopped stream.

## Boundaries

The change stays inside the renderer's dictation controller. Microphone access
already goes through the browser media API in the renderer, and no Electron,
preload, server or transport boundary is crossed.

## Risks / Trade-offs

- A failed overlay can still be visible when a new start begins (for example
  from the keyboard shortcut). Pressing Retry during that start clears the
  overlay would vanish with nothing in its place, so `retry()` checks
  `startingRef` first: it keeps the overlay, reports "Dictation is already
  starting." and opens no stream. The pending start then shows its own
  recording overlay.

- If setup awaited forever, dictation could not be started again until reload.
  `getUserMedia` settles when the user answers the prompt, and the guard is
  released in `finally` on every settled path, so this is the same exposure as
  today's hung start.

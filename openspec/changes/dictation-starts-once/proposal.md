## Why

A user who presses Start Dictation twice while the microphone permission prompt
is still open gets two microphone streams. Dictation records from the second
one, and when it stops, the first stays open: the operating system's microphone
indicator stays on until the window is closed (Gitea #752).

The re-entry guard in `useDictationController` checks whether the media
recorder is recording. The recorder exists only after `getUserMedia` resolves,
so a second start while the first is still waiting for the microphone passes
the guard, opens a second stream and overwrites the reference to the first.
Nothing can stop the first stream after that.

## What Changes

- A dictation start that is still opening the microphone or setting up capture
  blocks a second start. The second press reports "Dictation is already
  starting." and opens no microphone stream.
- The guard is released when the start finishes, whether it succeeds or fails,
  so the user can start dictation again afterwards.
- No protocol, settings or UI layout change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dictation`: "Recording flow" gains the scenarios "Second start while the
  microphone is opening" and "Start after a failed start".

## Impact

- `src/workspace/useDictationController.ts`: `startDictation`.
- `scripts/dictation-capture-lifecycle.test.mjs`: new test for a double start
  while `getUserMedia` is pending.

Out of scope: Cancel pressed, or the controller unmounted, while the microphone
is still opening, and the spec's "offers to cancel the first request" prompt for
a second dictation once recording has begun. These are separate, pre-existing
gaps.

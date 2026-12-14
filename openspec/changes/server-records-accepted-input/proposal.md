## Why

A user who turns on **Capture input** in Settings and starts a recording on a Terminay Server terminal gets a cast with output and resizes but no `i` events, so what they typed is missing from the replay (issue #1047). Two links are missing on the server path: nothing tells recording about input the server writes into a PTY, and recording never reads the server's `recording.captureInput` setting.

## What Changes

- The server composition records input at the terminal service's input boundary whenever recordings are configured, so every write the server authorizes into a PTY, from any input source, reaches recording once. A new `TerminalService.onInputWrite` reports it just before the PTY write, so a prompt the input provokes (such as `sudo`'s) cannot reach the cast first and push the password outside the sensitive-input window. Terminal query replies the server writes itself (ADR-0182) are not input and stay unrecorded.
- When the server has a settings repository, recording follows `recording.captureInput` and `recording.sensitiveInputPolicy` at each input event. Turning capture off or on mid-recording affects later input only; earlier events are not rewritten. Until settings are loaded, capture stays off and the policy is `drop`. A recording can narrow the setting (decline capture, ask for `drop`) but never widen it, and any policy other than `mask` is treated as `drop`.
- Masking sensitive input hides every character but line endings, not only printable ASCII, now that the server's `mask` setting reaches it.
- Server-core tests drive input over the terminal protocol and assert the recorded `i` events for capture on, off, unset, and switched mid-recording, plus unit tests for the new setting source on `RecordingService`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `recording`: "Capture lifecycle boundaries" records input before the PTY write and gains scenarios for accepted input, prompt ordering and query replies. "Input recording consent" states that the server's setting decides capture at each input event, in either direction, and that a recording can narrow it but not widen it.

## Impact

- `packages/server-core/src/terminalService/service.ts`: `onInputWrite`, called with authorized input just before the PTY write.
- `packages/server-core/src/composition.ts`: records input from `onInputWrite`; supplies a cached, settings-backed input policy to the recording service.
- `packages/server-core/src/recordingService/service.ts`: `setInputSettings` source, used where the constructor gave no explicit value; a recording's own choice narrows it; the policy fails closed to `drop`; masking covers every character.
- Both production hosts (`apps/terminay-server` and the desktop's embedded server) pick this up through the composition; no host code changes.
- No protocol, storage-format or UI change. Input capture stays off by default.

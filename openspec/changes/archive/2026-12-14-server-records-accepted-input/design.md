## Context

Terminay Server owns recordings (ADR-0017, ADR-0011). Every write the server authorizes into a PTY goes through `TerminalService.input`, which checks authorization and limits, writes, and then notifies `onInput` listeners. Activity already observes input there. Query replies the server writes itself go through `answerTerminalQuery`, which notifies no one, because they are not input (ADR-0182).

Two links are missing on the server path:

- Nothing connects input to `RecordingService.appendInput`. The input-source adapter offers `onInputAccepted` and `createRecordingInputCapture` adapts it, but the composition builds the adapter without it.
- Both production hosts (`apps/terminay-server/src/cli.ts` and the desktop's embedded server in `electron/main.ts`) construct `RecordingService` without `captureInput` or `sensitiveInputPolicy`. The server's `recording.captureInput` setting (labelled **Capture input**, default `false`) is stored but never read by recording.

The composition already owns the rest of the recording wiring (dimension resolver, resize and output observers) and already receives the server settings repository.

## Goals / Non-Goals

**Goals:**
- Every write the server authorizes into a PTY, from any input source (keyboard, paste, macro, dictation, MCP, remote, automation, workflow, launcher, window message), reaches recording once, ahead of any output it provokes.
- The server's `recording.captureInput` and `recording.sensitiveInputPolicy` settings decide capture, read at each input event, so a change in either direction applies to later input only.
- A recording can narrow what the server allows but never widen it, and every unclear policy fails closed.

**Non-Goals:**
- The desktop's in-process `TerminalRecordingService` (`electron/recording`) and its `writeRecordedTerminalInput` path.
- Any change to the cast format, protocol, or Settings UI.
- Removing the `captureInput` option from `recordings.start`; it is now bounded by the server setting.
- `recording.recordNewTerminals` on the server path.
- Streaming UTF-8 decode across input chunks; each write is decoded on its own, as today.

## Decisions

1. **Record input from a new `TerminalService.onInputWrite`, before the PTY write.** It is called in `TerminalService.input` after authorization, size and process checks, immediately before `process.write`. In the composition's existing `options.recordings` block, beside the resize and output observers, recording subscribes to it and calls `recordingService.appendInput?.(sessionId, decoded)`.
   - *Why before the write:* the sensitive-input filter opens a window when output looks like a password prompt and closes it at the next line ending. If input is reported after an awaited write (as `onInput` is), a prompt the write provokes, such as `sudo`'s, can be recorded first; the command line then closes the window and the password is recorded verbatim. A test drives exactly that.
   - *Alternatives:* `onInputAccepted` on the default input-source adapter, as the issue suggests: it fires after the write, too, and an injected adapter silently loses capture. Reordering the existing `onInput` listeners: it would change what activity and the desktop's input history observe for a write that then fails. A separate hook keeps those unchanged.
   - *Trade-off:* a write that is authorized but whose PTY write then fails (the process exited in between) is still recorded. That input was sent by the user and the terminal is ending, so recording it is accurate enough.

2. **Read the input policy from server settings through a setter.** `RecordingService.setInputSettings({ captureInput, sensitiveInputPolicy })` takes two resolvers, used only where the constructor gave no explicit value, so tests and callers with explicit options keep them. The composition calls it with optional chaining, since some recording services in tests are stubs. With a live setting, a recording captures input only while the setting allows it *and* the recording did not decline it (`start({ captureInput: false })` or `setInputCapture(false)`), and it drops sensitive input if either the setting or the recording asks for `drop`. The same rule sets the recording's initial metadata at `start`.

3. **Cache settings values; fail closed.** `ServerSettingsRepository.settings` clones the whole settings tree and throws until loaded. The composition reads the two values once, when first needed after load, and keeps them current with `onChange` (unsubscribed on shutdown). An unloaded repository yields capture off and policy `drop`, without caching that answer. Any policy other than `mask`, from the setting or from `start`, is treated as `drop`, and masking replaces every character but line endings, so a non-ASCII secret is not partly recorded.

Boundary: this crosses the terminal-session/recording boundary on the server only. Input is recorded by the server after it has authorized the write, under the server's own setting; clients can decline capture but cannot widen it.

## Risks / Trade-offs

- [An authorized write whose PTY write fails is still recorded] → Only when the process dies between the checks and the write; the input was the user's and the terminal is ending.
- [A recording observer throwing could disturb input] → `TerminalService` isolates `onInputWrite` listener errors, and the recording observer catches its own.
- [Capturing secrets] → Capture stays off by default, still governed by the existing consent copy and sensitive-input policy; prompts are now seen before the password; unclear settings fail closed (ADR-0057: terminal input is not confidential).

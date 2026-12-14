## Context

Terminay Server owns recordings (ADR-0017, ADR-0011). Every write the server accepts into a PTY ends in `TerminalService.input`, which authorizes the write, writes it, and then notifies `onInput` listeners. Activity already observes input there. Query replies the server writes itself (ADR-0182) bypass `input` and those listeners, because they are not input.

Two links are missing on the server path:

- Nothing connects accepted input to `RecordingService.appendInput`. The input-source adapter offers `onInputAccepted` and `createRecordingInputCapture` adapts it, but the composition builds the adapter without it.
- Both production hosts (`apps/terminay-server/src/cli.ts` and the desktop's embedded server in `electron/main.ts`) construct `RecordingService` without `captureInput` or `sensitiveInputPolicy`. The server's `recording.captureInput` setting (labelled **Capture input**, default `false`) is stored but never read by recording.

The composition already owns the rest of the recording wiring (dimension resolver, resize and output observers) and already receives the server settings repository.

## Goals / Non-Goals

**Goals:**
- Every write the server accepts into a PTY, from any input source (keyboard, paste, macro, dictation, MCP, remote, automation, workflow, launcher, window message), reaches recording once.
- The server's `recording.captureInput` and `recording.sensitiveInputPolicy` settings decide capture, read at each input event, so a change in either direction applies to later input only.

**Non-Goals:**
- The desktop's in-process `TerminalRecordingService` (`electron/recording`) and its `writeRecordedTerminalInput` path.
- Any change to the cast format, sensitive-input filtering, protocol, or Settings UI.
- Removing the `captureInput` option from `recordings.start`. With a settings source present it is overridden at the first input event, so it cannot widen capture past the server setting.
- `recording.recordNewTerminals` on the server path.
- Streaming UTF-8 decode across input chunks; each accepted write is decoded on its own, as today.

## Decisions

1. **Record input from `TerminalService.onInput`.** In the composition's existing `options.recordings` block, beside the resize and output observers, subscribe to `terminal.onInput` and call `recordingService.appendInput?.(sessionId, decoded)`. This is the boundary where the write has been authorized and accepted, it covers injected input-source adapters as well as the default one, it runs synchronously right after the PTY write, and it excludes ADR-0182 query replies. *Alternative:* `onInputAccepted` on the default `TerminalInputSourceAdapter`, as the issue suggests. Rejected: an injected adapter silently loses capture, the wiring would be split across the composition, and writes that reach `TerminalService.input` without the adapter would be missed. The issue's intent (a production caller for `appendInput`) is met either way.

2. **Read the input policy from server settings through a setter.** `RecordingService.setInputSettings({ captureInput, sensitiveInputPolicy })` takes two resolvers, used only where the constructor gave no explicit value, so tests and callers with explicit options keep them. The composition calls it with optional chaining, since some recording services in tests are stubs. The service already re-reads a function-valued `captureInput` on every `appendInput`; the same now applies to the settings source. So the server setting governs each input event, and a per-recording value from `recordings.start` or `setInputCapture` only applies when the server has no settings source.

3. **Cache settings values; fail safe.** `ServerSettingsRepository.settings` clones the whole settings tree and throws until loaded. The composition reads the two values once, when first needed after load, and keeps them current with `onChange` (unsubscribed on shutdown). An unloaded repository yields capture off and policy `drop`. Any policy other than `mask` is treated as `drop`, in the resolver and in `RecordingService`, so an unvalidated setting can only fail closed.

Boundary: this crosses the terminal-session/recording boundary on the server only. Input is recorded by the server after it has authorized and accepted the write, under the server's own setting; clients cannot widen what is recorded.

## Risks / Trade-offs

- [Input is reported after the PTY write, so a fast echo can be recorded before its `i` event] → Recording only accepted writes is the point of the boundary; the listener runs synchronously after the write, keeping the window small, and output replay is unaffected.
- [A recording observer throwing could disturb input] → `TerminalService` already isolates listener errors after the write is accepted, and the observer itself catches recording errors.
- [Capturing secrets] → Capture stays off by default, still governed by the existing consent copy and sensitive-input policy, and an unloaded or invalid setting fails closed (ADR-0057: terminal input is not confidential).

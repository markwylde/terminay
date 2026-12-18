## Why

A terminal can show two screens drawn on top of each other: lines from what it showed earlier, mixed into the current output, often on the same line (`> recap: old textAgent finished`). Resizing the window fixes it, because the program then redraws its whole screen. It happens most on remote connections when you switch back to a terminal running an agent TUI, and it can happen locally after congestion.

When a display falls too far behind to resume from what it rendered, it recovers onto a fresh presentation: the server sends a checkpoint, which is serialized emulator state meant for an empty emulator. The panel prepares its existing emulator for that checkpoint in two broken ways:

- On congestion recovery, including the recovery that follows a refused resume, it calls xterm's `clear()`. That keeps the cursor line and its text, keeps the cursor column, leaves the alternate screen, modes and attributes in place, and leaves a half-parsed escape sequence pending. The checkpoint is then written after the old text.
- On a fresh presentation requested by an unpark, reconnect rebind or Retry after an earlier refusal, it does not prepare the emulator at all.

Since `send-only-what-is-shown` (ADR-0168) a terminal off screen on a remote connection lets its attachment go and resumes when shown. An agent TUI that redraws constantly outruns the replay window while hidden, so the resume is refused and recovers through a checkpoint, and the overdraw appears on almost every switch back.

## What Changes

- Before it writes any checkpoint, the terminal panel returns its emulator to a blank initial state, on every attachment that can receive a checkpoint. The checkpoint then restores screen, scrollback, buffer, modes and mouse state from nothing, as the server serialized them.
- The preparation also ends any escape sequence the old stream was cut off in, and makes the cursor visible, so neither survives into the restored display.
- Output resumed without a checkpoint is unchanged: it continues from the display's existing screen.
- Regression tests reproduce the overdraw against a real xterm emulator, with the old preparation, and show the restored display equals its source after the fix.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-stream-congestion-and-recovery`: restoring a checkpoint replaces whatever the display showed before.

## Impact

- `src/components/TerminalPanel.tsx`: the checkpoint branch of the render queue.
- A new renderer helper for checkpoint restoration, with tests run in `test:workspace-models`.
- No protocol, server or checkpoint-format change.

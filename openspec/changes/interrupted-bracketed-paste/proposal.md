## Why

After an interrupted large paste, a shell or agent can stay in bracketed-paste mode and treat subsequent keystrokes, including Enter, as paste text. This affects reconnects with uncertain delivery, queue overflow, and control taken by a different device. It can leave the new controller unable to submit input.

## What Changes

- Close a bracketed paste whose opening reached the PTY and whose remaining chunks were dropped before delivering later input.
- Keep a paste that survives a same-panel attachment handoff in the existing ordered stream.
- Preserve scoped terminal write authorization, paste progress, Stop, and the existing interruption notices.

## Capabilities

### Modified Capabilities

- `terminal-workspace`: Restore normal terminal input after a chunked bracketed paste is interrupted.

## Impact

The terminal panel and client identify the chunks of one bracketed paste on the existing terminal-input operation. The server's per-session input queue uses PTY delivery results to decide whether a closing marker is needed.

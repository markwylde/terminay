## Why

An OpenCode terminal shows a yellow "working" dot in the sidebar for as long as OpenCode is open, even after its turn has finished. OpenCode is not one of the agents the detection library observes. It is a full-screen program that stays in the foreground, so the terminal fallback reads it as a silent running command and never settles.

OpenCode 2 already says exactly what it is doing, through the OSC 7501 program status protocol: `working`, `blocked` on a permission or question, `idle`, and `clear` when it exits. It only does so after the terminal answers its `OSC 7501;?` capability query. Terminay does not answer, so OpenCode never reports. The library cannot fill the gap either: OpenCode's TUIs share one background service, and nothing on disk links a TUI process to its session.

## What Changes

- The server answers a program's `OSC 7501;?` capability query on that terminal's PTY, as a terminal emulator does, without treating the reply as user input.
- The activity parser decodes OSC 7501 program status reports. Only the root record (no `id`) is used; per-session child records are ignored.
- Program status becomes a structured activity signal that ranks above command markers and foreground-process evidence. `working` is working, `blocked` raises attention, and `idle`, `done` and `error` are finished. `clear`, the shell returning to the foreground, or PTY exit ends the program's claim.
- The behaviour is generic. It works for any program that speaks OSC 7501, not only OpenCode, and it never names or detects a particular program.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-activity-signals`: adds the OSC 7501 program status signal and its capability reply, and puts program status first in the structured fallback order and in the generic interpreter's precedence.

## Impact

- `packages/server-core/src/activity/` (types, parser, reducer, service): a new `programStatus` signal and a query signal that never reaches the reducer.
- `packages/server-core/src/terminalService/service.ts`: a server-internal way to answer a terminal query on a PTY that does not notify input listeners.
- `packages/server-core/src/composition.ts`: wires the query reply from activity to the terminal service.
- No protocol, client or UI change. Clients already render working, finished and attention.
- No change to agents, their configuration or their launch (ADR-0051): answering a capability query is what any terminal that supports the protocol does.

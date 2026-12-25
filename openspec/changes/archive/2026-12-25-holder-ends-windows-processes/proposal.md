# End held terminals' processes on Windows

## Why

On Windows, closing a kept terminal removes its tab but leaves the shell and its
jobs running, unseen, until the whole session holder exits. Closing one before
its first output can end the holder, and every kept terminal with it (#1462).

The holder passes POSIX signals to node-pty, which refuses them on Windows:
at once for a terminal that has printed, and later from its own output callback,
uncaught, for one that has not. The in-process adapter handles this already
(#1436); the holder does not.

## What Changes

- The holder ends a Windows process with `kill()` and no signal, once per
  process, for closing a terminal, a signal request and closing the holder.
- A closed console is sent no further input or resize.
- One helper does this for both the in-process adapter and the holder.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds the requirement that a held terminal's
  process is ended on Windows.

## Impact

`packages/server-core`: `sessionHolder/holder.ts`,
`terminalService/nodePty.ts` and a new shared helper. No protocol, UI or
POSIX behaviour change. A holder already running keeps its old code until it
drains.

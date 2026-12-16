## Why

A Desktop window connected to a remote Terminay Server opens Help → Performance log and gets only "The Performance log is only available for the Local server on Terminay Desktop." The person running terminals on a remote machine is the one most likely to need to see which terminal is eating CPU or memory there, and today they cannot without shelling in (issue #1191).

The same window shows a second defect on macOS: the "Performance" title is drawn underneath the traffic lights at the top left, because the window reserves no band for them. Settings already keeps its headers clear of the traffic lights; the Performance log does not, and its header also cannot be used to drag the window.

## What Changes

- A Terminay Server reports a bounded, on-demand performance snapshot of itself: its own process CPU, memory and event-loop delay, and CPU, memory and disk for each of its terminals' process trees. It advertises this as a new protocol capability and answers it to any authenticated read client.
- The Performance log window, when the window is bound to a remote profile or presented by a browser host, reads that snapshot from its own server instead of showing the Local-only message. It shows a "This server" section and the Terminals table, measured when the window opens and again when the user chooses Refresh. It never samples on a timer.
- A server that does not offer the capability (an older server) gets a plain message saying the server does not report performance, rather than the Local-only text.
- The Local Desktop window keeps its current main-owned snapshot (startup timeline, Electron processes, live samples). Desktop main still refuses that snapshot to a remote-profile window or a browser host.
- On macOS the Performance log header sits below the traffic lights and drags the window, as Settings does. Linux and Windows auxiliary windows have a native frame and reserve no band, unchanged.
- The per-terminal resource sampler moves from `electron/diagnostics/` into `server-core` so the Desktop main process and every server share one implementation.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `local-desktop-diagnostics`: the Performance Log window is opened in the focused window's own profile, and for a remote profile or browser host it shows its server's on-demand snapshot instead of refusing outright.
- `server-runtime-and-protocol`: servers advertise and answer a bounded server performance snapshot.
- `settings-shortcuts-and-desktop-integration`: the macOS traffic-light band requirement names the Performance log and the framed Linux/Windows case explicitly.

## Impact

- `packages/protocol`: new `serverPerformance.ts` (capability, operation name, snapshot types, bounds).
- `packages/server-core`: new `serverPerformance/` service (process measurement, terminal sampler moved from Electron), registered in `composition.ts`.
- `electron/main.ts`, `electron/diagnostics/terminalResources.ts`: import the moved sampler.
- `src/components/PerformanceLogWindow.tsx` and `.css`, `src/web/ConnectedWebRendererWorkspace.tsx`, `src/web/connectedRendererWorkspace.css`: remote source, Refresh, and the macOS band.
- Tests: protocol/service node tests, renderer E2E for the remote source and the traffic-light band.

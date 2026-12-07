## Why

When a PTY adapter applies a resize asynchronously — the contract allows it,
`PtyProcess.resize` may return a promise — a resize that reverses an in-flight
one is dropped as a same-size no-op. The client believes the terminal is back at
its original size while the PTY settles at the size from the earlier, still
pending resize, so the terminal shows one grid while the client lays out
another. Both adapters shipped today apply resizes synchronously, so the defect
is latent, but it is a real hole in the contract that any host- or
session-holder adapter that defers the PTY resize falls into (issue #766).

## What Changes

- The server's same-size resize suppression compares the requested dimensions
  against the **latest requested** size for the session, not against the size
  the PTY has finished applying.
- A resize that differs from that latest requested size is always delivered to
  the PTY, even while an earlier resize is still in flight.
- The canonical session dimensions — what a snapshot reports, what an
  attachment is told, and what presentation checkpoints follow — track the size
  the PTY last applied, and never a size the PTY did not take.
- When a resize is rejected, or is overtaken by a newer request that then
  fails, the same-size comparison falls back to the size the PTY holds, so a
  later resize for a different size is still delivered.
- A resize that repeats the latest requested size is still suppressed, so
  focus and controller-claim repaints are not turned into PTY resizes.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `terminal-workspace`: the server-side contract that a same-size resize is
  suppressed only against the latest requested size, that the canonical and
  observed dimensions follow the size the PTY applied, and that a rejected or
  overtaken resize does not leave the same-size comparison pointing at a size
  the PTY never took.

## Impact

- `packages/server-core/src/terminalService/service.ts`: `TerminalService.resize`
  tracks the latest requested size for suppression and falls it back to the
  applied size once nothing is in flight, so the canonical dimensions and the
  presentation checkpoint always track the size the PTY took.
- Observable downstream of the service, without their own change:
  `packages/server-core/src/terminalService/inputSources.ts` stores the
  canonical dimensions it reads after `TerminalService.resize`, and
  `packages/server-core/src/terminalService/protocol.ts` publishes them to
  attachments; both now end at the latest request because the service does.
- New unit coverage in `packages/server-core/test/` exercising an asynchronous
  PTY provider whose resize is still in flight, including out-of-order
  completion and a rejected resize, plus the ownership snapshot the input
  adapter keeps.
- No protocol, wire, or security-boundary change: resize still requires the
  same live-session authorization, and no new data crosses a boundary.

## Why

A user who upgraded with **Record new terminals** on, then turned it off in Settings, still has every terminal an agent opens through MCP, or a native folder launch opens, captured into a library the Recordings timeline never lists. Terminals they open themselves follow the setting; terminals the host opens do not (#1040). On a standalone Terminay Server the same host-opened terminals are never recorded even with the setting on.

Technically, Desktop's `createServerOwnedTerminalSession` (`electron/main.ts`) reads `recording.recordNewTerminals` from the device file `terminal-settings.json`, which the first-run server-settings migration leaves behind, and starts the desktop's older `TerminalRecordingService`, whose store is separate from the embedded server's `RecordingService`. The standalone server's MCP terminal opener never consults the setting at all.

## What Changes

- A terminal the host opens for itself (MCP `open_terminal`, `split_terminal`, `create_project`'s first terminal, Desktop's native folder launch) is recorded exactly when the server's own **Record new terminals** setting is on, on Desktop and on a standalone server.
- That recording is started by the server's `RecordingService` before the PTY spawns, so it captures the first output, carries the project and server, finalizes on exit like any other, and appears in the Recordings timeline.
- The policy is read in one place in `@terminay/server-core` (`recordNewTerminalsFrom`), wired into each server's `RecordingService` as `defaultRecordNewTerminals`, and applied through the existing `startIfEnabled` seam.
- Desktop's main process no longer constructs or feeds the older desktop recording writer: nothing starts it any more, so its output, input, resize, exit and shutdown wiring goes.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `recording`: adds the requirement that host-opened terminals follow the server's **Record new terminals** setting and record into the server's library.

## Impact

- `packages/server-core/src/recordingService/`: new `recordNewTerminalsFrom` policy reader, exported.
- `electron/serverTerminalAuthority.ts`: `create` accepts a `beforeSpawn` hook given the resolved launch.
- `electron/main.ts`: `createServerOwnedTerminalSession`, the embedded `RecordingService` options, and removal of the older writer's wiring.
- `apps/terminay-server/src/mcp/openTerminal.ts` and `cli.ts`: the standalone opener starts recording by the same policy.
- Tests: a `main.ts` source contract, server-core unit tests of the policy, and opener tests. No protocol, settings schema or UI change.

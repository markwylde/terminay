## Why

A remote Desktop window refused because too many windows are connected to the server says "Too many windows connected to this server. Close another window and retry." The user closes another window and presses Retry, and the window answers with the same refusal forever: Retry never contacts the server again, and neither does reloading the window. The only way out is to close the window and open a new one (issue #1039).

Technically, Desktop main holds the `window-limit` refusal as the window's last failure, schedules no retry for it, and lets nothing clear it. Both `recover()` (Retry) and `recoverConnection()` (reload) short-circuit to the held refusal without making an attempt.

## What Changes

- **Retry connection** after a window-limit refusal makes one fresh attempt at the server. If a window is free the window reconnects; if not, it shows the refusal again.
- Reloading a window held on a window-limit refusal makes one fresh attempt too, and reconnects when a window is free. If the server is still full, the reloaded window shows the refusal at once instead of waiting out the 90-second setup deadline with the wrong message, and its Retry works.
- The workspace's own recovery requests still get the held refusal without contacting the server, and no backoff timer is armed for it.
- A pairing refusal is unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: adds a requirement that Retry and reload after a window-limit refusal each make one fresh attempt.

## Impact

- `electron/serverUiDocumentEndpoint.ts`: the remote document endpoint's held-failure handling in `recover()` and `recoverConnection()`, and an answer for a document that holds no endpoint yet.
- `electron/serverUiPreload.ts` and `electron/desktopRemoteRecoveryContract.ts`: a document with no endpoint asks main what became of its connection (generation `0`) instead of only waiting for a port.
- `scripts/remote-endpoint-reconnect-retry.test.mjs` and `scripts/remote-preload-unclaimed-recovery.test.mjs`: reproduction tests for Retry and reload after a window-limit refusal.
- `openspec/specs/connections-and-client-hosts/spec.md`: the new requirement, synced in the same pull request so its test tag resolves.
- No server, protocol or renderer change. The window limit itself is unchanged.

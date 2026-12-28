## Why

A terminal opened from the workspace can print its startup output or exit before automatic recording begins. This leaves the start of the cast missing, especially when the workspace is connected over a slow link (#1723).

## What Changes

- Read the owning server's **Record new terminals** setting during workspace terminal creation and start capture before the PTY spawns.
- Keep manual recording controls and use server-reported state for the workspace's recording indicator.
- Verify that the cast contains startup output exactly once even when the PTY delivers it before the creation reply.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `recording` makes workspace creation explicit in the existing first-output scenario.

## Impact

The server's terminal creation, recording composition and workspace projection, the shared protocol capability, and the normal and file-tree workspace creation paths.

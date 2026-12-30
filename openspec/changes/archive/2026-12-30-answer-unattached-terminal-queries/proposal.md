## Why

Programs started in a background terminal can stall while waiting for a terminal reply. The first tab opens from a checkpoint and cannot recover a query the server has already parsed.

## What Changes

- Answer supported terminal queries from the server when no controlling attachment receives the live output.
- Keep one reply owner across attach, replay, and control changes.
- Preserve the controller's normal replies, raw output, and the existing clipboard and user-input boundaries.

## Capabilities

### Modified Capabilities

- `terminal-workspace`: Define reply ownership for standard terminal queries.

## Impact

Affects the server's headless terminal, terminal output metadata, and the renderer's input gating. No visual changes.

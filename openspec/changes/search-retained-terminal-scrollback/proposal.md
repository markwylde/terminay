## Why

A terminal search can miss an error that is still in scrollback. The response byte allowance also limits how much of the terminal the search examines.

## What Changes

- Search every visual row available in the terminal's retained text presentation.
- Apply `max_bytes` and `max_matches` when building the response. Keep the existing defaults and limits.

## Capabilities

### Modified Capabilities

- `mcp-server` clarifies which rows search examines and when its response budget applies.

## Impact

The MCP host and server terminal adapter read retained text from the canonical emulator. Issue #1516 owns ANSI rendering and the Truncation boundaries requirement.

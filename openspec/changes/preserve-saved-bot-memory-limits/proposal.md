## Why

Opening a bot's Environment page can change its saved memory limit without a user edit. A saved 256 MiB appears as 0.3 GiB, and autosave treats the rounded value as a new limit.

## What Changes

- Show a concise GiB value in the memory field that preserves the saved byte count when parsed.
- Preserve the saved memory byte count while viewing the page or editing another limit.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots` requires the Environment limits form to preserve saved limits until edited.

## Impact

The Environment settings form and its Chromium component tests change. The server continues to validate and store limits in bytes.

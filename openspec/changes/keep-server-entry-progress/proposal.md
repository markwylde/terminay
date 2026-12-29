## Why

A workspace that takes longer than ten seconds can keep showing loading dots with no explanation. If the initial status element arrives after the timer fires, the startup observer loses its chance to announce progress.

## What Changes

- Publish the pending-entry message when the status element becomes available after the deadline, and clear it on entry load or failure.
- Drive the existing ten-second startup tests with a controlled browser clock and cover markup that arrives after the deadline.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts` spells out when delayed loading markup must announce a pending workspace entry.

## Impact

The startup observer in the verified workspace bundle and its browser recovery tests.

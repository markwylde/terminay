## Why

The upgrade card can stay on **Starting the upgrade** after the server reconnects with no attempt for the request. The card cannot be closed, and a later unrelated outage is reported as an upgrade failure.

## What Changes

- End the card at the reconnect deadline if the server is back and has published no matching attempt for the pending start request.
- Mark the start step failed and show the reason in the finished card and in Notifications.
- Let a matching attempt received before the deadline determine the outcome.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts` gains a connection-level ending for a start request that has no matching attempt when the reconnect deadline expires.

## Impact

The shared server upgrade model and its tests in `src/workspace/`.

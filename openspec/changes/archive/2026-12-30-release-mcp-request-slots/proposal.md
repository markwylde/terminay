## Why

Bots can lose access to Terminay tools during a run after cancelling calls. The relay holds the cancelled calls' reservations while the MCP session ends them without a response.

## What Changes

- Release the reservation for a cancelled request on its adapter connection.
- Continue enforcing the request limit and duplicate ID check for live requests.

## Capabilities

### Modified Capabilities

- `mcp-server` specifies when a bot relay releases a cancelled request's reservation.

## Impact

The host-side Terminay MCP relay and its unit tests change. The container adapter and message format remain compatible.

## Why

A bot can lose access to its MCP tools for the rest of a run after reading an ordinary terminal with non-English text or box-drawing characters. The container relay escapes Unicode as it forwards JSON, so a response that fits the server's byte limit can overflow the adapter's limit. Large Unicode requests can also lose the connection on their way to the host.

## What Changes

- Preserve Unicode in frames forwarded by the container adapter and relay in both directions.
- Return a JSON-RPC error for a call whose bounded request or response exceeds the byte budget once wrapped for forwarding. Keep the same connection available for later calls.
- Exercise both directions with synthetic text on the real Python entry points.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server` specifies Unicode delivery and the handling of an over-budget relay frame for `terminay` and `terminay_bot`.

## Impact

The change touches the container MCP adapter and relay, the protocol specification, and a local transport regression. It uses the existing private sockets, relay envelopes, and server authentication. It requires no new dependencies.

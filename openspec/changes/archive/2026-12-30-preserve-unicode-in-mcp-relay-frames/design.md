## Context

Both bot MCP servers use the same Python stdio adapter and container relay. Node's host bridge encodes messages as JSON lines and checks their UTF-8 length. Python currently serializes with ASCII escapes, inflating non-ASCII content after Node has already checked it. The adapter also escapes outbound requests before the relay checks their size.

## Goals

- Preserve the content of JSON-RPC messages across stdio, the private Unix socket, and the engine exec stream.
- Keep the per-frame budget and return a per-call error when a bounded message cannot fit in its next envelope.

## Decisions

- Encode compact JSON with `ensure_ascii=False` and UTF-8 with `backslashreplace`. This encodes isolated surrogate code units as JSON escapes and valid astral characters as UTF-8. Forwarding the original bytes would require extracting and rebuilding the JSON envelopes, and could retain ASCII escapes supplied by the client.
- The adapter checks the frame containing the relay secret. The relay checks the host-bound frame with its connection number. If either write would exceed 131072 bytes including the newline, return JSON-RPC error `-32600` to the originating adapter only for a request with a string method and string or integer ID. An agent-originated response, notification, or unsupported message shape does not receive an error.
- The relay checks the re-encoded response before writing to the adapter. If it does not fit, the relay replaces a response with JSON-RPC error `-32603` for the same string or integer ID. It discards an over-budget host notification. The adapter copies relay output bytes to stdout.
- Before writing an error, measure its UTF-8 frame including the original ID and newline. If that frame does not fit, discard it. Errors contain no relay secret or message body apart from the ID.
- A frame that exceeds the raw ingress bound is handled at the receiving boundary before parsing. The client path closes only that connection, including its pending calls. The supervised host stream retains its separate ingress handling. An envelope overflow from a complete, bounded client message keeps the current connection open, and no client overflow affects sibling sessions.

## Verification

Run an isolated Node test with both adapter modes, the shipped Python scripts, and the host-only relay fixture. Verify original Unicode and isolated surrogate preservation, exact byte limits, correlated size errors in both directions, oversized notification handling, and later calls on the same connection. Use only synthetic traffic.

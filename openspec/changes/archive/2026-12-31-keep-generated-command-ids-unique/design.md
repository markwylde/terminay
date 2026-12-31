## Context

The client currently appends a base-36 counter and a generated token to its client ID, then trims the assembled string. With 127 or 128 characters in the client ID, the trimming drops the entire counter and token. The server receives both commands with the same ID and correctly applies its connection-scoped idempotency rule.

## Decisions

- In the shared client command path, construct the full suffix before calculating the available prefix length from the protocol's `MAX_ID_LENGTH`. Trim the client prefix to that length and append the suffix. Keeping the existing counter, token generator, and separators preserves the generated shape wherever the prefix already fits and works in both browser and Node runtimes.
- Use the full client ID in the handshake and pass caller-supplied command IDs through verbatim, so explicit retries retain their identity. Generated command IDs remain opaque on the wire. Authorization and replay enforcement belong to the server under the existing connection boundary.
- Verify the behavior with two saves and a query through the same in-memory client/server connection at each reported length. A client wire test also verifies distinct IDs through a base-36 counter rollover and confirms a caller-supplied ID is sent verbatim. The existing retry test exercises retained outcomes.

## Rollout

The generated IDs fit protocol v1, so clients can ship the fix independently of servers.

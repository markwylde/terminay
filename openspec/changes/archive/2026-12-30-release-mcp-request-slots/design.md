## Context

The authenticated bot relay holds a set of outstanding request IDs for each adapter connection. Its MCP SDK session can abort a call without replying, so the response path alone cannot account for the call's end.

## Goals / Non-Goals

Release a cancelled call's reservation through the existing connection and SDK session. This change concerns request accounting at the authenticated host relay boundary. The connection and request limits, the capability boundary, and SDK cancellation semantics still apply.

## Decisions

- Validate with the SDK's JSON-RPC notification and cancellation schemas. Forward a cancellation only if it still targets the same reservation on that connection. This prevents a delayed notification from aborting a request admitted after the notification arrived. The current SDK treats zero and the empty string as absent, so their reservations continue to follow the normal response path.
- Use a map keyed by the original string or numeric request ID, with a unique value per reservation. After forwarding the cancellation, queue release in a microtask behind the SDK's notification handler. If delivery fails synchronously, the release is never scheduled. Compare the reservation identity again before deletion in case a normal response already freed it.
- Admission stays synchronous and bounded. While the SDK's cancellation is pending, the call still occupies its slot, so a pipelined request can receive the existing limit error. The relay adds no queue of unreserved requests.

## Risks / Trade-offs

The release ordering depends on the SDK's current notification dispatch. The deterministic regression observes the abort signal as well as the freed reservation, using an in-memory SDK session without a control endpoint or container.

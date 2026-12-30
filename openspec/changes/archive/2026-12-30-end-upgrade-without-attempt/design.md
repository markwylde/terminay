## Context

The model records the request id before sending a start. A lost reply can represent a server restart or a request that never reached the server. Reconnecting currently clears the one-shot deadline, even while the model still has only the request id.

## Decisions

- Keep the existing reconnect deadline when a device reconnects to an attempt-publishing server and has yet to learn the attempt id for its request. Arm a deadline if a card restored from memory has already reconnected and has no timer. An attempt snapshot that has not arrived yet, an empty snapshot, or a snapshot for another request leaves the request pending. This gives a matching attempt time to arrive after the connection becomes ready.
- Clear the wait once the matching attempt is known and the connection is back. Its stage and ending come from the server. At expiry, a connected request still waiting for its first match fails at the start step and raises one notice. A server that is offline when the timer expires, including after another drop, uses the restart failure path. A late ending alone does not reopen the failed request. A pending attempt that the server publishes later is followed in the same way as any newly observed attempt.
- Use the existing card and notification presentation. The workspace model ends its local wait and clears the remembered follow state. The server remains the authority for upgrade attempts. The change stays within the workspace model and crosses no privilege or protocol boundary.

## Trade-off

A server can reconnect with a snapshot before an attempt publication arrives. Waiting through the existing deadline avoids failing on the snapshot alone. The ending describes the missing report because the client cannot know whether a request was delivered.

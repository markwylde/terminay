## Why

One part of the workspace that mishandles an unexpected server event can stall
the whole workspace: every pending request fails, every live view stops
updating, and the connection shows as lost although the server and transport
are healthy (Gitea #758).

`TerminayClient` delivers events to subscription listeners from inside its
transport read loop, with no guard around each listener. A listener that throws
is treated as a failed transport: the client calls `failDisconnected()`, which
rejects every pending request, drops every subscription and marks the
connection stale. The same is true of resync listeners and connection-state
listeners.

## What Changes

- Each event, resync and connection-state listener call is isolated. A listener
  that throws does not stop the read loop, does not stop the other listeners
  (on the same subscription or on others) and does not disconnect the client.
- The listener's error is reported, not swallowed: through a new optional
  `TerminayClientOptions.onListenerError(error, context)` hook, or to
  `console.error` when no hook is given.
- A state listener that throws while `connect()`, `resync()` or `close()`
  changes state no longer fails or interrupts that call.
- Buffered events replayed to a listener that attaches late are isolated in the
  same way, so one throw does not lose the rest of the replay.
- A listener removed during a dispatch is not called for the rest of it.
- The activity and notification clients reload from the server snapshot when
  their store refuses a live event, since that no longer forces a reconnect.
- No protocol, wire format or UI change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds the requirement "A failing client
  listener stays local to that listener".

## Impact

- `packages/client-core/src/client.ts`: listener dispatch in `process()`,
  `setState()`, and `subscribe()`'s `onEvent`/`onResync` replay.
- `packages/client-core/src/types.ts`: `onListenerError` option and
  `ClientListenerErrorContext` type.
- `packages/client-core/src/activityClient.ts`, `notificationsClient.ts`:
  reload on a refused event.
- Tests in `packages/client-core/test/client.test.mjs`,
  `activity-client.test.mjs` and `notifications.test.mjs`.

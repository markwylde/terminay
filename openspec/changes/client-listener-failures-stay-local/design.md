## Context

`TerminayClient.readLoop()` (`packages/client-core/src/client.ts`) decodes each
frame and calls `process()` inside one `try`. `process()` calls subscription
listeners (`for (const listener of subscription.listeners) listener(event)`),
resync listeners, and, through `setState()`, connection-state listeners. Any
throw unwinds to the loop's `catch`, which calls `failDisconnected()`: it
closes the transport, rejects every pending request with
`ClientDisconnectedError`, clears every subscription and publishes `stale`.

A reproduction test pushes one event to a subscription whose first listener
throws. On unchanged code the client ends `stale` with
`ClientDisconnectedError("transport disconnected")` whose cause is the
listener's error, and the pending query is rejected. A throwing state listener
also escapes `failDisconnected()` itself as an unhandled rejection.

This change stays inside client-core, the untrusted renderer side. It crosses no
process, transport or security boundary: the server sees no change, and the
transport is only closed when it actually fails.

## Goals / Non-Goals

**Goals:**

- A throwing event, resync or state-change listener affects only its own call.
- Read-loop failures that are not listener failures (decode, inflate,
  transport errors) still disconnect the client as before.
- The listener error stays visible to developers and diagnostics.

**Non-Goals:**

- Isolating listeners in feature clients built on top of `TerminayClient`
  (workspace, terminal, etc.). They own their own dispatch.
- Guarding the `__terminayClientDiagnostic` global. It is a test-only probe
  installed by the e2e harness, not an application listener.
- Unsubscribing or quarantining a listener that keeps throwing. It is the
  caller's code; it keeps receiving events.

## Decisions

1. **Guard each listener call, not `process()`.** A `try/catch` around each
   call keeps later listeners running and keeps the read loop's `catch` for
   real transport and protocol faults. Wrapping `process()` as a whole would
   also hide protocol bugs in the client itself, and still skip later
   listeners.
2. **Report through an optional hook, defaulting to `console.error`.**
   `onListenerError(error: unknown, context)` receives whatever the listener
   threw and `{ kind: "event" | "resync" | "state", subscriptionId? }`;
   `subscriptionId` is always set for event and resync failures, including
   late-attach replay. Without a hook the error goes to `console.error`, which
   exists in every runtime the client runs in (renderers, Node tests, server
   processes). A hook that itself throws falls back to `console.error`, so
   reporting can never re-enter the read loop.
   Alternatives rejected: `globalThis.reportError` — it is absent in Node and,
   in renderers, raises a `pageerror` that e2e suites already treat as a
   failure; rethrowing on a microtask — in Node that is an uncaught exception
   that kills the process.
3. **Guard state listeners in `setState()`.** `setState()` is also called from
   `connect()`, `resync()`, `close()` and `failDisconnected()`. Guarding it
   there means a throwing state listener cannot turn a good handshake into a
   failed connect, stop `close()` before it closes the transport, or escape
   `failDisconnected()` as an unhandled rejection.
4. **Late-attach replay uses the same guard.** `onEvent` and `onResync` replay
   buffered state synchronously to the new listener; a throw there would
   otherwise escape to the caller and drop the rest of the replay.
5. **Skip listeners removed during a dispatch.** A throw used to end the
   dispatch loop; now it always runs to the end. The loop iterates a copy and
   skips a listener that was removed, or stops when the subscription itself was
   removed or the client closed, so nothing is delivered to a listener its
   owner just detached.
6. **Feature stores that refuse an event reload.** `ActivityClient` and
   `NotificationClient` apply events to stores that throw on a malformed event.
   That throw used to disconnect the client, which forced a reload on
   reconnect. With the client staying connected, the store would stay a
   revision behind until a later event revealed the gap, so these listeners
   now reload from the server snapshot and rethrow for reporting.

## Risks / Trade-offs

- A listener that throws on every event now logs on every event instead of
  disconnecting once. That is the intended trade: noisy but live. No app code
  sets `onListenerError`, so these go to `console.error`, which some e2e specs
  collect.

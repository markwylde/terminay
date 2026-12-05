## Why

A terminal can stop streaming while the rest of the window keeps working, and
pressing its Retry does nothing; only a full window reload brings it back
(#879). The server widens a terminal's stream only when the client
acknowledges what it rendered, and the client waits for that reply, and for
the reply to detaching a terminal, with no deadline. When one acknowledgement
reply never arrives, that terminal stalls, and every later re-attach on the
same client (the panel's own recovery, then Retry) first waits on that
unanswered acknowledgement before it even asks the server. Nothing on that path
ever ends, so the panel looks dead until a reload throws the client away.

## What Changes

- A terminal acknowledgement with no reply fails within a bounded,
  suspension-aware deadline, so a stalled stream becomes a visible, retryable
  terminal error instead of a silent freeze.
- Re-attaching a terminal (recovery, Retry, unpark, rebind) waits only a
  bounded time for the replaced attachment's acknowledgement flush and detach,
  so a lost reply to that cleanup can no longer block it. Attaches of one
  terminal still never overlap.
- A late detach of a replaced attachment can no longer remove the replacement
  from the client.
- Content-free diagnostics record each expired wait.
- A regression test reproduces the stuck stream and the no-op Retry and shows a
  fresh client (a reload) attaches.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-stream-congestion-and-recovery`: "A display can always recover"
  now also requires that a lost reply never holds a display unrecoverable.

## Impact

- `packages/client-core/src/terminal.ts`: timings, acknowledgement deadline,
  bounded wait for the replaced attachment's cleanup, guarded map delete,
  diagnostics.
- `packages/client-core/test/terminal-retry-after-lost-reply.test.mjs`: new
  regression tests.
- No protocol, server or UI change.

## Why

When the web manager opens an attached connection and the server returns an id
that fails the framed identifier grammar, the attach handler throws after the
transport is already open. The user's framed workspace waits forever for an
answer it never gets, a remote session is left open with nothing holding it, and
the rejected message-listener promise surfaces as an unhandled rejection.

## What Changes

- Validate the server id returned by `openConnection` inside the attach
  handler's `try`, before the connection is committed to the manager's attached
  set.
- On a failed attach, close the transport the delegate already opened, release
  the manager's record of it, and answer the attach request with a typed
  `attach-failed` error.
- Make the framed message listener consume a handler's rejection, so a
  throwing handler can never surface as an unhandled rejection.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: the manager's attach behaviour is tightened so
  a failed attach always answers the frame and never leaves an opened transport
  behind.

## Impact

- `apps/terminay-web/src/framedConnectionHost.ts` (attach validation, orphan
  cleanup, and the message-listener backstop).
- `apps/terminay-web/test/framed-connection-host.test.mjs` (regression tests).
- No protocol, schema, or dependency changes; the framed message shapes are
  unchanged.
- The in-flight, unimplemented `one-window-one-server` change removes the
  attached-connection surface this fixes. The fix is correct for `main`; its
  spec scenario is folded into the requirement that change removes, so the two
  do not conflict at archive time.

## Why

A server attached to a Desktop window never comes back once its connection
drops or the window is reloaded. Its tabs stay greyed, Retry does nothing,
and after **Force reload** the new document waits forever for a channel that
is never sent. Meanwhile the previous document's connection keeps holding one
of the server's window slots.

The cause is in main's per-window bookkeeping (`DesktopWindowConnections`):
`attach()` returns early for any record it already has, and a lost lane only
marks its record offline. A re-attach therefore hands back the dead connection
id and never opens a lane. A main-frame reload or a renderer crash does not
touch the attached set at all, so the old lanes stay open and the new document
gets the stale ids. This contradicts *Native window reload preserves binding*
and *Connection failure behaviour* in `connections-and-client-hosts`
(issue #1038).

## What Changes

- Every `attach()` gets its own lane under a new connection id. Any record
  already held for the profile — lost, delivered, or still opening — is
  superseded: its open is aborted, and the new lane opens only after the old
  open has finished and its lane is closed. (The issue suggested sharing a
  record while it is still opening; review showed that two callers would then
  share one preload endpoint, and the stale one closes it under the newer.)
- Each attachment carries an `AbortSignal`; detaching, replacing, or releasing
  it aborts an open in progress, which then posts no endpoint.
- A lane lost while it is still opening is reported as a failed attach, not
  as connected.
- Desktop releases a window's attached set when its main frame commits a
  new document (`did-navigate`: reload, Force reload) and when its render
  process is gone. The window stays usable, and its next attaches wait until the
  released lanes are closed.
- Spec: a new requirement, *Attached connections recover after loss*, beside
  the existing reload and failure requirements.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: adds *Attached connections recover after
  loss*.

## Impact

- `electron/desktopWindowConnections.ts` — attach sharing/replacement rules,
  abort signal, `releaseDocument()`, `releaseOnDocumentLoss()`.
- `electron/main.ts` — wire `releaseOnDocumentLoss` for every server-UI window;
  pass the signal to `openDesktopRemoteLanes` and check it before posting an
  endpoint.
- `scripts/desktop-window-connections.test.mjs` — reproduction and behaviour
  tests.
- No protocol, renderer, server, or browser-host change.

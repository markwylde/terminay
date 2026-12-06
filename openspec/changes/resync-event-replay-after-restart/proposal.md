## Why

After the server restarts, a client that reconnects with the revision it
confirmed before the restart is silently left stale: the ordered event journal
begins again at revision 0, so a subscription from a higher revision is
answered with an empty replay and no resync. The client believes it is caught
up while its workspace, terminal, and activity state are frozen at the
pre-restart view.

## What Changes

- A subscription whose starting revision is ahead of the journal's current
  revision is answered with a resync rather than an empty event list, so a
  client reconnecting across a restart is told to resync instead of
  silently going stale.
- That client's resync watermark is the journal's current revision and cursor,
  so it is re-anchored to the restarted server rather than kept at its stale
  revision.
- Replay within the retained window, bounded-window resync, live delivery,
  cursor format, and the wire envelope are unchanged.

Detecting a stale cursor once the new journal has already passed it needs a
per-boot journal identity carried in the cursor, and is out of scope for this
change (see the design's Non-Goals).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: a subscription from a revision ahead of the
  journal's current revision resynchronizes the client instead of returning no
  events.

## Impact

- `packages/server-core/src/events.ts` (`OrderedEventJournal.replay`).
- `packages/server-core/src/types.ts` (`EventReplay` resync watermark fields).
- `packages/server-core/src/connection.ts` (`activateEventSubscription`
  resync watermark; `ServerConnection.subscribe` inherits the replay fix).
- `packages/server-core/test/connection-lifecycle.test.mjs` (restart-resync,
  behind-window, live-after-resync, snapshot-provider, and journal-level cases).

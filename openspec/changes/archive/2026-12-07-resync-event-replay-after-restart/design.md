## Context

`packages/server-core/src/events.ts` implements the transport-independent
`OrderedEventJournal` shared by every ordered feature event (workspace,
activity, agents, notifications, files, and more). `append` assigns each event
the next integer revision and retains a bounded window; `replay(afterRevision)`
returns the events after the client's revision (`kind: 'events'`) or a
`kind: 'resync'` with an optional feature snapshot, when the client's revision
cannot be served from the journal.

The journal is in-memory: its revision counter begins at 0 on every server
boot. A client that confirmed revision N before a restart reconnects and
subscribes from N. `replay(N)` finds `oldest === undefined` (no events yet) and
falls through to the `kind: 'events'` branch, returning an empty list. The
client concludes it is caught up and never resynchronizes, so its workspace,
terminal, and activity views stay frozen at the pre-restart state.

`connection.ts` owns the wire side: `activateEventSubscription` calls
`journal.replay(fromRevision)` and, on a resync, sends an `event_resync`
watermark carrying `snapshot?.revision ?? fromRevision`. The generic journal is
constructed with no snapshot provider (`composition.ts`), so in production the
watermark echoes the client's own revision.

## Goals / Non-Goals

**Goals:**

- A subscription whose starting revision is ahead of the journal's current
  revision resynchronizes the client instead of returning an empty list.
- The resync watermark re-anchors that client to the live journal's current
  revision and cursor.
- Replay within the retained window, the bounded-window resync, live delivery,
  and the wire envelope are unchanged, and no cursor format or capability
  changes.

**Non-Goals:**

- Detecting a stale cursor once the new journal has already passed it. If a
  client confirmed revision 5 and the restarted server appends events 1..40
  before the client reconnects, `replay(5)` returns events 6..40 of a different
  history. Telling those apart needs a per-boot journal identity: either carried
  in the cursor (the boot epoch the issue offers as an alternative), which
  changes the cursor format on the wire and every client's
  `cursor === String(revision)` validation, or carried in the server hello as a
  per-boot instance field for the client to reset from. Both are larger changes.
- Feature-owned revision authorities — the activity reducer, the notifications
  manager, the Git service, and the file watch registry each keep their own
  `replay(afterRevision)`. This change does not alter them; each owns its own
  snapshot provider and restart handling.
- Persisting the journal across restarts, or replaying pre-restart events.
- Changing feature snapshot providers, projection, or authorization.
- The congestion lane's `createResyncFrame` (`connection.ts`), which replaces a
  backed-up lane with a resync at the latest delivered event's revision. That is
  a delivery path, not a replay path, and is unchanged.
- Clients that do not advertise the `events.resync` capability. The resync
  envelope is capability-gated, so such a client still receives no notice; the
  bundled client always advertises it (`client.ts`), and this predates the
  change.

## Decisions

- **Treat a starting revision ahead of the journal's current revision as a
  resync, detected in `OrderedEventJournal.replay`.** A revision the journal
  never issued is unambiguous evidence of a different journal instance, so the
  honest answer is "resynchronize", never "you are caught up". This is the fix
  the issue names and keeps the guarantee in the one method every replay path
  calls. Rejected the boot-epoch alternative for this change: it is a wire-format
  change for a case the existing resync envelope already covers, and it is
  recorded as a Non-Goal above.
- **Anchor the resync watermark to the journal's current revision and cursor
  only when the client was ahead.** `OrderedEventJournal.replay` computes the
  watermark at the resync decision and returns it on the `EventReplay`
  (`revision`/`cursor`), so the connection never recomputes it after an await
  and cannot race an event appended in between. `activateEventSubscription`
  uses the snapshot's revision and cursor when a provider supplies one, then
  replay's watermark, then the client's own revision. A client behind the
  retained window keeps the existing watermark (its own revision), so no
  in-window behaviour changes.
- **Relax the snapshot-revision guard only for the ahead case.** The existing
  guard rejects a snapshot older than `afterRevision`, which is correct when
  the client is behind (the snapshot must not lose events it could have
  replayed). When the client is ahead, a snapshot at the server's current
  (lower) revision is exactly right, so the guard applies only when the client
  is not ahead. The generic journal has no snapshot provider in production
  (`composition.ts`), so this branch is exercised by tests only today, but the
  class supports a provider and must not throw on a valid restart resync.

## Risks / Trade-offs

- **An ahead client resyncs to a snapshot older than its revision.** → Intended:
  the pre-restart revision no longer exists, and feature snapshots are the
  authoritative current state. The client is marked stale and refreshes through
  the reset paths its stores already provide for a restarted server
  (`activityClient.reload`, `notificationsClient`, `agentStatus`).
- **The watermark can cover events queued while the subscription activated.**
  → On a resync the server already drops those queued events and relies on each
  feature refetching its scoped snapshot; the watermark is the journal position
  the client re-anchors to, so it stays consistent with those refreshed
  snapshots.
- **Replay is a hot path.** → The change adds one integer comparison before the
  existing window check; the retained-window filter is unchanged.

## Boundaries

The change stays inside `packages/server-core`, the server's own protocol
implementation. It crosses no Electron-privilege, project/window, or
terminal-session boundary and asserts no new authority: replay and projection
are unchanged for a client whose revision is within the journal, and the
resync path already existed for the bounded-window case. Both replay entry
points are covered — the wire subscription `activateEventSubscription` and the
host-facing `ServerConnection.subscribe` — because the decision lives in
`OrderedEventJournal.replay`.

## Context

`DesktopServerOwnedExposure` is the Desktop projection over the server-owned
hosted pairing host. Its `register(exposure)` runs `startHostedPairingHost` for
an exposure and owns the Desktop listeners that turn a server-side approval
event into a host notification: `onApprovalRequested` (a device is waiting, show
the match code) and `onApprovalResolved` (re-project status). One field,
`stopApprovalSubscriptions`, holds the unsubscribe pair for whichever exposure
is currently bound.

Two callers run `register`: `toggle`, for the exposure being exposed, and
`replaceExposure`, which builds a replacement beside the live exposure — for a
rotate, a new session origin, or an identity reset — and swaps to it only after
the replacement's hosted signaling host has started. It is the replacement path
that is at risk: the live exposure is still the one serving pairing rooms until
the swap, so its Desktop listeners must not be disturbed unless the replacement
actually starts.

The listeners are a host-side concern, not a transport or device-trust one.
ADR-0013 keeps the approval decision and credentials on transport-authenticated
channels; ADR-0015 makes direct and hosted exposure share one device registry,
approval queue, and pairing policy; ADR-0048 keeps authority with the device,
not a connection; ADR-0011 records the remote-device boundary this sits behind.
None of them constrains which exposure object the Desktop listeners are bound
to, which is why the ordering defect is a Desktop-local one.

## Goals / Non-Goals

**Goals:**

- A replacement that fails to start leaves the live exposure's approval
  notifications and status projections exactly as they were.
- A replacement that starts moves the listeners to the replacement and stops
  them on the replaced exposure, as it does today.
- One owner of `stopApprovalSubscriptions` at a time, so a later rotation or
  shutdown cannot leave a stale unsubscribe pair behind.

**Non-Goals:**

- No change to `startHostedPairingHost`, the pairing room lifecycle, the device
  registry, approval transport, or any persisted shape.
- No new host UI, diagnostic, or error state; the failed rotate already reports
  its error through the existing status projection.
- No change to how the replacement is carried devices, closed, or revoked.

## Decisions

**Decision: bind the approval listeners only after `startHostedPairingHost`
resolves.**

`register` captures the started host in a local (`const hosted = await
startHostedPairingHost(...)`), then unsubscribes the previous exposure's
listeners and binds the new ones, then returns `hosted`. If the start throws,
the function never reaches the unsubscribe or the bind, so
`stopApprovalSubscriptions` still points at the live exposure.

Alternatives considered:

- *Bind before the start and restore on failure.* Rejected: it needs a second
  copy of the previous listeners to reinstall, duplicates the subscription
  setup on the failure path, and still has to unwind if the restore itself
  fails. Not touching them is simpler and has no failure path of its own.
- *Have `replaceExposure` own the subscription ordering.* Rejected: it would
  split the pair of subscription and start across two methods, and `toggle`
  uses `register` too.

**Decision: keep `stopApprovalSubscriptions` as the single owner.**

The failure path does not write the field at all, so there is no window in
which it names a dead replacement. `replaceExposure`'s catch still shuts the
candidate down; that shutdown is the candidate's own and does not touch the
Desktop field.

## Risks / Trade-offs

- **A device could request approval in the moment between the host starting and
  the listeners binding.** → The window is synchronous work on the event loop
  (no `await` between `startHostedPairingHost` resolving and the bind), and an
  approval also needs the peer to complete transport authentication and submit
  an enrollment; the requested fix trades a permanent loss (a failed rotate
  silences all later approvals) for a momentary one. The alternative keeps the
  defect.
- **A start that resolves after the host was already closed.** → Unchanged from
  before: `register` returns the host to its caller, which owns closing it. The
  subscription is bound to the exposure, not the host, so a close does not
  orphan it.

## Migration Plan

None. The change is in-process and has no persisted state, wire message, or
stored secret. Rollback is reverting the source change.

## Open Questions

None.

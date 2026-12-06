## Context

`DesktopServerOwnedExposure` is the Desktop projection over the server-owned
hosted pairing host. Its `register(exposure)` runs `startHostedPairingHost` for
an exposure and owns the Desktop listeners that turn a server-side approval
event into a host notification: `onApprovalRequested` (a device is waiting, show
the match code) and `onApprovalResolved` (re-project status). One field,
`stopApprovalSubscriptions`, holds the unbind pair for whichever exposure is
currently bound.

`register` has two callers:

- `toggle`, for the exposure being exposed. When the session origin changed it
  shuts the previous exposure down before building the new one
  (`serverOwnedExposure.ts:183-192`), so by the time `register` runs there is no
  live exposure to preserve; when the origin is unchanged it re-registers the
  existing exposure.
- `replaceExposure`, which builds a replacement beside the live exposure — for a
  rotate, or an identity reset — and swaps to it only after the replacement's
  hosted signaling host has started. This is the path at risk: the live exposure
  is still the one serving pairing rooms until the swap, so its Desktop
  listeners must not be disturbed unless the replacement actually starts.

The listeners are a host-side projection of an event that has already crossed
the transport-authenticated boundary. ADR-0013 keeps the approval decision and
credentials on transport-authenticated channels; ADR-0015 makes direct and
hosted exposure share one device registry, approval queue, and pairing policy;
ADR-0048 keeps authority with the device, not a connection; ADR-0011 records the
remote-device boundary this sits behind; ADR-0120 makes the host serve runtime
exposure control over the application protocol, which is the surface this
projection keeps truthful. None of them constrains which exposure object the
Desktop listeners are bound to, which is why the ordering defect is a
Desktop-local one.

## Goals / Non-Goals

**Goals:**

- A replacement that fails to start leaves the serving exposure's approval
  notifications and status updates exactly as they were.
- A replacement that starts moves the listeners to the replacement and stops
  them on the replaced exposure, as it does today.
- One owner of `stopApprovalSubscriptions` at a time, so a later rotation or
  shutdown cannot leave a stale unbind pair behind.

**Non-Goals:**

- No change to `startHostedPairingHost`, the pairing room lifecycle, the device
  registry, approval transport, any persisted shape, or the new-session-origin
  path.
- No new host UI, diagnostic, or error state, and no change to how the failure
  is surfaced: `replaceExposure` still rejects to its caller, which reports it.
- No hardening of failures that occur *after* the replacement's host starts
  (for example a throw from the replaced host's `close`); that is a separate,
  pre-existing concern and out of scope here.

## Decisions

**Decision: bind the approval listeners only after `startHostedPairingHost`
resolves.**

`register` captures the started host in a local (`const hosted = await
startHostedPairingHost(...)`), then unbinds the previous exposure's listeners and
binds the new ones, then returns `hosted`. If the start throws, the function
never reaches the unbind or the bind, so `stopApprovalSubscriptions` still points
at the serving exposure.

Alternatives considered:

- *Bind before the start and restore on failure.* Rejected: it needs a second
  copy of the previous listeners to reinstall, duplicates the binding setup on
  the failure path, and still has to unwind if the restore itself fails. Not
  touching them is simpler and has no failure path of its own.
- *Have `replaceExposure` own the ordering.* Rejected: it would split the bind
  from the start across two methods, and `toggle` calls `register` too.

**Decision: keep `stopApprovalSubscriptions` the single owner.**

The failure path does not write the field at all, so there is no window in which
it names a discarded replacement. `replaceExposure`'s catch still shuts the
candidate down; that shutdown is the candidate's own and does not touch the
Desktop field.

## Risks / Trade-offs

- **A device could request approval in the moment between the replacement's host
  starting and the listeners binding.** → The gap is not reachable in the
  replacement path: the replacement's pairing URL is advertised to clients only
  when the swap makes it the serving exposure, which happens after the bind. The
  bind is also synchronous work on the event loop with no `await` between the
  start resolving and the bind, and an approval additionally needs the peer to
  complete transport authentication and submit an enrollment. The alternative
  keeps the permanent defect — a failed rotate silences every later approval.
- **A start that resolves after the caller has gone.** → Unchanged: `register`
  returns the host to its caller, which owns closing it, and the listeners are
  bound to the exposure, not the host, so a later close does not orphan them.

## Migration Plan

None. The change is in-process and has no persisted state, wire message, or
stored secret. Rollback is reverting the source change.

## Open Questions

None.

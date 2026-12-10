## Context

A window holds one primary connection, whose bundle it runs, and any number of
attached connections (`ConnectionsContext.primary`, `connections`). The window
works in one server at a time: `requestedServerId` follows the active tab and
falls back to the primary, and `currentServerId` is derived from it. Every
per-server surface reads `byServerId.get(currentServerId)`. App also receives
`terminalClientContext` as a prop (`primaryClientContext`), which is the
primary's context and which other primary-aware paths prefer.

The installed PWA's manager frames one session origin and gives that session a
`SessionNotificationsHost` (ADR-0060, pending `pwa-push-notifications`):
an enrolment minted for that server's pairing, a count slot written only by
that server's own framed session, and banner targets whose identifiers belong
to that server. `bindPushHost` sends the enrolment as `push.enrol` on the
client it is given and reports `push.visibility`.

ADR-0047 accepts one server per window, but the `one-window-one-server` change
that removes attached connections is not yet implemented, so attached
connections exist in the running product and this boundary must hold now.

## Goals / Non-Goals

**Goals:** everything that crosses the `SessionNotificationsHost` — enrolment,
withdrawal, visibility, count, banner target — stays with the primary
connection.

**Non-Goals:** push for attached servers. An attached server gets an enrolment
only from its own session origin, which is unchanged. The manager's count for
the primary while the user works in an attached server is held, not live.

## Decisions

- **Push reads `primaryClientContext ?? primary?.context`.** That is the
  connection whose session origin the manager framed, and the same order other
  primary-aware paths in App use. The registry refuses a second primary and
  never detaches it, so the binding is stable across tab switches and is
  neither torn down nor re-run by them. Alternative considered: keep reading
  `currentServerId` and skip binding when it is not the primary. Rejected: it
  would still tear the binding down on each switch, leaving the primary's
  last visibility report stale.
- **`serverPushes` reads the primary's capabilities.** A primary that does not
  push leaves push inert even when an attached server pushes.
- **The count is reported only while working in the primary.** The count the
  window computes is for the server it works in. Rather than compute a second
  count for the primary, the window writes nothing while it works elsewhere,
  and the slot keeps the primary's last count until the window returns. A
  stale-but-correct-owner count is preferable to another server's number.
- **A banner target opened elsewhere returns to the primary first.** The
  target is held, the window goes to the primary server and the target's
  project as a cross-server tab activation does, and the terminal is selected
  once the session server's collection holds the project and one of its
  folders lists the terminal. Folders publish one at a time, so a held target
  waits rather than being dropped when the first folder lacks it; it is
  dropped when the window leaves the primary, or after 15 seconds. The
  decision is a pure helper, `stepHeldNotificationTarget`, so it is tested
  behaviourally.
- **The count waits for the session server's collection.** Besides working
  in the primary, `maySessionReportCount` requires every project in the
  window's collection to be one of the primary's projection, so the render
  that still holds an attached server's projects reports nothing.
- **No surface reads the previous server's state for one render after a
  switch.** The window's inventory lives in App state and survived a switch,
  and the published-notifications snapshot was replaced only in an effect, so
  the first render on the session server still held the attached server's
  terminals and list. The inventory is now kept per server, and a folder's
  workspace publishes into the server whose tree it was mounted in, including
  the empty list it publishes on unmount. The snapshot is kept with the client
  it was read from, and a snapshot from another client is never returned.
  Alternative considered: wait a render, or for a fresh object, before
  reporting. Rejected: it depends on effect order and on how fast each source
  republishes, and a count could still be computed from mixed inputs.

## Security boundary

This is the ADR-0060 boundary "paired server → manager origin (push)": one
server's key, token and count slot are reachable only by that server's origin,
and a banner's identifiers are delivered to that server's session only. The
change keeps all of them on the connection of the framed origin and off every
attached server. No new boundary is introduced.

## Risks / Trade-offs

- On first connect `primary.context` is absent and nothing is bound until it
  arrives. During a reconnect the registry keeps the old context until the
  replacement is ready, so the binding stays on the primary throughout and is
  rebound when its client changes.
- App cannot be rendered in a `node --test` unit, so its wiring is checked
  from source, as the file's existing App wiring test is. The decisions that
  can go wrong across a switch, the held banner target and the count gate,
  are pure helpers with behavioural tests, and `bindPushHost` stays covered
  behaviourally.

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
  once that project's inventory is present. A target whose project inventory
  arrives without the terminal is dropped, as on the primary today. Leaving
  the primary again drops a held target.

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
- The tests are source-wiring checks, as the file's existing App wiring test
  is: App cannot be rendered in a `node --test` unit. `bindPushHost` itself
  stays covered behaviourally.

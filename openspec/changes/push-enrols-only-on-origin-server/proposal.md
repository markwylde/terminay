## Why

A PWA session on server A that has server B attached hands A's push enrolment
to B as soon as the user clicks a tab of B (issue #1013). B then holds A's
routing id, sealing key and relay token. A is left enrolled but stuck at
"visible", because its visibility listener was detached while its connection
stayed open, so A stops pushing while the window is hidden. If A's
notifications are off, B instead receives `push.withdraw` and loses its own
enrolment.

The same window also writes B's notification count into A's count slot on the
manager, and looks up a banner from A among B's terminals, where a matching
project and session id would select a terminal on the wrong server.

All three read the server of `currentServerId`, and `currentServerId` follows
the active tab: activating a tab of another attached server calls
`setRequestedServerId`, which rebinds the workspace to that server. The
manager's notifications surface belongs to the session origin it framed, the
window's primary connection (ADR-0060: "one server's key, token, and count slot
are reachable only by that server's origin").

## What Changes

- The workspace binds push enrolment, withdrawal and visibility to the
  primary connection, gated on the primary's own push capability, never to the
  server of the active tab. Switching tabs across servers neither enrols nor
  withdraws push on any connection.
- The workspace reports a count to the manager only while it works in the
  primary server. While it works in an attached server it reports nothing, and
  the primary's slot keeps its last value.
- Opening a banner while an attached server's tab is active first returns the
  window to the primary server and selects the terminal there, never a
  terminal of the attached server.
- After a switch, the window never reads the previous server's terminals or
  published notifications as the new server's: the inventory is kept per
  server and the published list is kept with the client it came from.
- Tests in `scripts/push-host.test.mjs` assert each of these wirings.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: a framed session's push enrolment,
  visibility, count report and banner targets stay with the primary
  connection, whichever attached server's tab is active.

## Impact

- `src/App.tsx`: the push binding, the count report and the banner target read
  the primary connection; the inventory is kept per server.
- `src/workspace/usePublishedNotifications.ts`: the snapshot is kept with its
  client.
- `scripts/push-host.test.mjs`: the reproduction test and wiring checks
  (already in `npm run smoke`).

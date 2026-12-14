## Why

When a person moves a terminal that has an app window to another project, the
window stops answering. Its buttons, messages and model context fail with "only
the client controlling this terminal can speak for its windows", and observers'
mirrors of it stop, although the same client still controls the terminal
(Gitea #1045).

The server re-homes a moved terminal's session in every owner that keys on its
project (terminal, activity, agents, recordings, workspace), but not in app
windows. A window keeps the project it was opened in, so the controller check
looks for the presentation lease under the retired identity and finds none:
every message, upload, model context update, view request and mirror publish is
refused. Mirror watchers are also never re-checked, so a connection bound to the
old project could keep receiving recordings of a terminal it can no longer
attach to.

## What Changes

- When a terminal moves to another project, each of its app windows moves with
  it: the window's project becomes the terminal's new project, its stored record
  is rewritten, and clients are told the windows changed.
- The client that controls the terminal under its new identity can again send
  window messages, upload attachments, set model context, make view requests,
  and publish mirror recordings. An MCP App view's requests go to the connected
  server as it runs for the new project.
- Work bound to the old identity ends with it (ADR-0043): an attachment upload
  under way is abandoned and its partial files removed, a message waiting for
  approval is not typed, a running view request gets no answer, held view
  responses and unsent model context are dropped, and the terminal's
  "Allow for this terminal" grants end.
- A client bound to the old project no longer sees or watches the moved
  terminal's windows. Every mirror watcher the new boundary does not admit is
  dropped, even when the terminal has no window at the time of the move. A
  client bound to the new project can see them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-app-windows`: adds that a window follows its terminal to another
  project, and that a move ends what was under way for the old project.

## Impact

`packages/server-core` only: `AppWindowService.rehomeSession`, the mirror relay
keeping each watcher's claims and pruning them on a move, and the composition's
re-home follower list. No protocol change. Clients already refetch windows on
`app-windows.changed`, so project badges follow the move; the moved terminal's
running view restarts from its document when the client reattaches, as it does
for any change of controller. No new UI, so the pull request carries no
screenshots.

## Context

`createServerCoreComposition` re-homes a moved terminal in `rehomeTerminalSession`
(ADR-0043): it retires the old identity (presentation leases, resize ownership,
checkpoints) and then asks each owner that records the session's project to
follow. Each follower runs on its own, after the workspace has committed the
move, and a failing one must not undo it.

`AppWindowService` records the project a window was opened in and never changes
it. Its controller check (`isPresentationHolder`) and the mirror's
`presentationHolder` look up the lease by `{ projectId, sessionId }`; message
delivery, Window Messages approval and MCP App view requests also use the
window's project. After a move those lookups use the retired identity. The
mirror relay keeps watchers by connection and client id only, and never
re-checks their boundary after `watch`.

## Goals / Non-Goals

**Goals:** a moved terminal's windows keep working for the client that controls
the terminal; the project boundary of windows and mirrors follows the terminal;
nothing begun under the old identity completes under the new one.

**Non-Goals:** changing how or when a client reattaches after a move; keeping a
running view's in-page state across the move; any client or UI change.

## Decisions

1. **`AppWindowService.rehomeSession(sessionId, targetProjectId)` follows the
   move** (project/session boundary, ADR-0011/0043; persistence, ADR-0076). It
   sets the project of every window of the session, ends what was under way
   (decision 4), then publishes, which rewrites the stored records (the store
   fingerprint includes the project) and appends `app-windows.changed` so
   clients refetch. A session already in the target project is a no-op.
   Alternative, resolving the project from the terminal service on every check:
   it couples each check to another service and still leaves stored records and
   the client boundary check wrong.
2. **The composition calls it from the follower list**, after the identity is
   retired, as another independent follower. The workspace stays the record of
   where a terminal lives (ADR-0043 decision 4). Alternative, a subscription to
   terminal re-home events: there is none today, and the follower list is where
   every other owner already follows.
3. **The mirror re-checks watchers against the new boundary** (project security
   boundary, ADR-0011/0039). The relay keeps each watcher's authenticated claims.
   On a move, `AppWindowMirrorRelay.rehomeSession(sessionId, targetProjectId)`
   removes every watching connection whose claims do not admit the target
   project and session, and forgets the outstanding snapshot request, which was
   asked of the retired identity's holder. It runs whether or
   not the session has a window at that moment, so a watch left from a closed
   window cannot outlive the move. Watchers the new boundary admits keep
   watching. `app-windows.mirror.publish` answers a window outside the caller's
   boundary as `not_found`, as every other window operation does. The holder is
   not told to stop: retiring the identity has already
   ended its lease, and the reattaching controller asks for the mirror status
   as it starts the view. Alternative, dropping every watcher: an unbound
   observer would lose a mirror it is still entitled to and has no signal to
   re-watch.
4. **A move ends what was under way under the old identity** (ADR-0043 decision
   2, attachment contract ADR-0046). Each window carries an abort controller for
   its current project; a move aborts and replaces it. A plain message or an
   attachment message still waiting for Window Messages approval, and a running
   MCP App view request, are passed that signal and give no result once it is
   aborted; message delivery checks it again between approval and typing. A
   pending attachment upload is abandoned and its partial files removed, and a
   finish already closing its last file sees the upload has ended and types
   nothing, leaving any upload begun after the move alone. Held large view
   responses and unsent model context are dropped. The composition also revokes
   the terminal's MCP approvals and session grants
   (`mcpApprovals.revokeTerminal`), so an "Allow for this terminal" grant made
   under the old project does not apply in the new one even when the terminal
   holds no MCP capability whose revocation would have ended it. Alternative,
   letting the new controller continue them: a connection bound to the old
   project could no longer reach the window to finish or cancel, leaving it
   wedged as sending.
5. **An MCP App view's requests follow the window's project.** The gateway
   forwards them to the connected server as it runs for the window's project,
   so after a move they reach the server for the new project. That is the
   boundary the terminal now lives in; state a local server kept for the old
   project is not carried over, as for any other per-project process.

## Risks / Trade-offs

- [Risk] Between the move and the client reattaching under the new identity no
  client holds control, so a message sent in that gap is refused. → Mitigation:
  that is the same answer as for a terminal nobody controls; the client
  reattaches as part of the move.
- [Risk] The running view restarts when the client reattaches, losing in-page
  state. → Mitigation: unchanged behaviour for any change of controller; out of
  scope here.
- [Risk] A watcher list per session grows a claims field. → Mitigation: the
  claims are already on the request context; nothing new is stored on disk.

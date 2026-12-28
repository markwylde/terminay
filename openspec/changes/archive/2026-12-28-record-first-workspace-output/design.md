## Context

Workspace creation awaits `terminal.create` before sending a second command to start recording. A short-lived shell can already have printed and exited when that second command arrives. Native and MCP launches already evaluate the owning server's recording policy before spawn.

## Goals / Non-Goals

Capture the entire workspace terminal output, preserve the existing recording indicator and manual controls, and keep terminal startup independent of recorder failures. This change covers normal workspace launches, including launcher and file-tree entry points. Cast format, input policy, automation policy, and the tab design stay as specified.

## Decisions

1. At the privileged terminal creation boundary, run a callback supplied by the authorized workspace terminal operation after launch validation and reservation and before the PTY factory. It starts capture using the owning server's recording policy, trusted project and terminal metadata, and the launch's cwd, shell and dimensions. The host's existing launch routes and automations retain their own policy. Starting after the reply, even with retained output replay, would require a second path to order exit and output.
2. Reuse the privileged PTY output and exit observers. Finalize a recording started for a failed creation, including a resolved spawn rejection or a workspace publication rollback. The unresolved test path reports spawn failure through its exit reason. A recorder failure must be isolated from both terminal startup and terminal cleanup.
3. Publish only recording ID and lifecycle state through the authorized workspace panel projection. Update it when lifecycle changes, including manual stop and write failure, and clear stale active state after interruption. Use canonical workspace reconciliation to update the existing indicator when its panel can be presented. A field on the creation reply would reach only the initiating client. A parallel observer protocol would duplicate workspace projection and scoping for this panel state. Protocol clients cannot set recording state through a workspace command.
4. Advertise pre-spawn recording to the workspace as an optional server capability. The packaged Desktop UI can connect to an older standalone server, so it keeps the follow-up start for a peer without that capability. The new server still accepts a redundant start without creating a second cast, including after the terminal exits.

## Risks / Trade-offs

- A PTY can emit output and exit while its listeners are being attached. Activate capture before the factory is invoked, and test a short-lived process over the framed protocol.
- Recording state callbacks also report byte counts. Only status and ID transitions can commit workspace state.
- The recording may start before the workspace panel exists. Reconcile the newly published panel against the recorder, and use trusted panel metadata as it becomes available.

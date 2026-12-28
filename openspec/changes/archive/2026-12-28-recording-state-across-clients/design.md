## Context

The recorder owns capture. The initiating renderer currently takes the result of a recording command and updates its Dockview parameters. Another renderer can read the recording from the library while its workspace still describes the tab as idle.

## Goals

Show server recording state at first load and during live updates wherever the existing terminal tab and menu are presented. Keep the current indicator, menu, and last-recording action. Capture policy and file format are outside this issue.

## Decisions

1. At the recording-service-to-workspace boundary, project lifecycle changes into the terminal panel. Take the current state at the common reducer path for terminal panel creation so every launcher can publish the right state in its first revision. A lifecycle-only observer excludes per-chunk progress and metadata changes. Polling the library would miss transitions and require every renderer to infer state from recording history.
2. At the workspace persistence boundary, persist the small presentation change with its revision and send it through scoped snapshots and change records. Before exposing a restored workspace, clear active or failed capture state from the previous server process. Recording recovery remains in the recording service. A second live channel would require a separate authorization projector, subscription, and ordering fence for this low-rate lifecycle.
3. At the project and client trust boundaries, the server derives panel state from the recorder and resolves control authority from the session's actual project. Start requires a live session. A scoped client can acknowledge Stop on an idle session it owns. Panel create and update input cannot set recording fields or change a terminal panel's session ID. Publish a bounded status, opaque recording IDs, and the recorder's path-free failure message. The active ID clears on stop or failure. The finished ID is retained for Reveal last recording within the recording's project.
4. At the renderer boundary, project status into Dockview on adoption and live reconciliation. A stopped or absent state clears the active indicator, and a failed state uses the existing failure indicator. Recording commands report returned failures to their caller. Applying successful command replies directly could overwrite a newer state seen from another view.

## Risks / Trade-offs

- Progress notifications could add workspace writes on the PTY path → the composition subscribes only to start, finalize, and failure.
- A stored active status could outlive its capture after a restart → the workspace recovery pass clears the active status before publication.
- A panel could move to another project → the active capture follows canonical session ownership, and a completed recording ID stays scoped to the project of the capture.
- Views may receive stale command responses → the workspace revision controls tab presentation.

## Migration Plan

The new fields are optional. Existing workspace documents read as idle until the recorder supplies a state.

## Context

The workspace profile launcher already sends a transient profile ID to the canonical terminal creation operation. Shell settings uses the catalogue from the connection represented by its server place.

## Goals / Non-Goals

Deliver the issue mockups using the shared Settings rows and outlined buttons at desktop and touch sizes. Rows fill the pane and wrap their actions at narrow widths without width caps. Keep **Use once** separate from the existing copy editor and the revisioned profile mutations.

## Decisions

- Use the workspace's active project identity. Browser Settings observes the current selection in its workspace. A native Settings window receives the originating selection when opened and revalidates it against its connection's current projection. An unavailable project or a server mismatch disables the action with guidance to open a project on the shown server and reopen Settings. A project awaiting its start choice directs the user to finish starting it.
- Derive optional panel and folder IDs from the active project's projection. A started project without a panel can still launch.
- Send the discovered ID and the project placement through that same server connection's existing terminal create operation. The server resolves the executable and working directory, authorizes the project, and publishes the new terminal through the existing workspace projection.
- Keep terminal create status and errors scoped to the shown server and separate from profile save state. Disable repeated launches while a request is in flight, and report a failed launch inline.
- Keep the existing copy editor and durable-default filtering. Replace the selector help text and the discovered row's copy label with the wording in the mockups.

## Risks / Trade-offs

An active project or discovered shell can disappear while Settings is open. Read the current projection when launching and show a refusal in Settings. Existing terminal authorization and launch validation remain authoritative.

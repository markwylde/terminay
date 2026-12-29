## Context

Standalone and embedded Desktop prepare and commit their own canonical file
binding. Server Core owns language sessions and authorizes the root edit.

## Decisions

- The renderer's root editor and standalone MCP root edit both use
  `project.root.update`. The generic client workspace command rejects root
  edits. Project creation, the first folder choice for a rootless project, and
  restoration establish an initial binding.
- The named operation compares the prepared canonical root with the current
  workspace root immediately before applying the edit. After the workspace
  accepts a different root, the host signals Server Core synchronously as soon
  as it swaps the project file resolver. The embedded host updates Git after the
  swap, so requests during that wait already use sessions at the new root. If
  Git rejects after the swap, the retired sessions stay retired with the old
  binding.
- At the signal, Server Core removes the project's cached sessions and pending
  diagnostics. The existing language shutdown path stops the children
  asynchronously, including children still starting. A slow or failed stop
  cannot delay the workspace acknowledgement or make the retired session
  reusable. A late result from a retired session returns typed unavailable.
- The current host-owned canonical resolver supplies the root for the next
  launch. A rejected edit or an alias of the current canonical root preserves
  the live session.

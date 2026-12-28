## Context

`closeProject` closes the host presentation early when the window holds one
project and does not outlive it. The host's `route.close` only closes the native
window.

## Decisions

- A popped-out window's last project is not removed optimistically: terminal
  lifecycle waits for the server. The renderer sends `project.close`, then
  `view.close`, then closes the window. A refused close leaves the project where
  it was.
- The emptied view is removed, matching the tear-off and popout paths. Left
  behind, it would be a workspace window with nothing in it. Any refusal keeps
  the window open: the server refuses a view that holds a project, and closing
  the window would hide that project.
- A presentation that holds every view's projects (a browser) removes no view.
- Discarding a failed project creation in order to retry it does not empty
  the window, so it closes the project alone.
- A repeat close is ignored until the first one settles.
- Without a server workspace there is nothing to close remotely, so the window
  closes at once.

The renderer sends the owning server two commands it already sends, then asks
the host bridge to close its window. No boundary changes.

## Risks

- A slow server keeps the emptied window up until it answers.

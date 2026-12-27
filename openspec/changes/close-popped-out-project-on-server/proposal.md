## Why

Closing the only project of a popped-out window makes the window go away while
the project and its terminals keep running, even after the user confirms Close
project for a busy terminal (#1467). The collection closes the native window and
returns before it sends the server's project close, and closing a window changes
nothing on a server.

## What Changes

- The project is closed on its server first; the window closes after the server
  accepts it.
- The emptied workspace view is removed with the window, as when a window's last
  project is moved elsewhere.
- A project close the server refuses leaves the window open with its project.
- Cancelling Close project changes nothing.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-dashboard`: closing the last project of a popped-out window closes
  the project on the server, then the window.

## Impact

`src/workspace/useProjectCollection.ts`, and the creation retry in
`src/App.tsx`. No protocol, server or host change.

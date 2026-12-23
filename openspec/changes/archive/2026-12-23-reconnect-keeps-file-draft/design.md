## Context

`FilePanel` builds its gateway from the connection's `FileViewerClient`. A reconnect, or `forFolder()` on a changed context, gives a new one; the load effect runs again and the content effect replaces the draft buffer with the disk text. A desktop-remote connection, and a reconnect whose first attempt failed, also remount the whole workspace, and file tabs are not part of the server-owned workspace, so they go with it.

Everything here is renderer-side. No preload, privilege or protocol boundary is crossed.

## Goals / Non-Goals

**Goals:** unsaved edits survive a client replacement and a workspace remount; a changed disk copy is never silently shown over, or silently written over.

**Non-Goals:** keeping drafts across an app restart or page reload; reopening clean file tabs after a remount.

## Decisions

1. **The content load never reads over an unsaved draft.** The panel records the disk state (mtime and size) its draft rests on, at each read and save, and saves declare it as their base (ADR-0195), never the state a new connection has just reported. When the content effect runs over a dirty draft it reads nothing; if the file's state differs from the recorded one (or from the one Keep local edits accepted) it raises the existing conflict. *Alternative:* keep the client stable across reconnects. Rejected: every other panel effect needs the new client.
2. **Drafts are retained in a module-level store, written when a dirty panel unmounts.** The store is keyed by server, project, folder, folder root and path: plain folders of a project share a root, so the folder is part of the key. A mounting panel starts from the retained draft and file information instead of an empty buffer, so a file deleted meanwhile still shows the edits, so decision 1 then checks it against the disk. It lives in memory only: file contents are never written to device storage. *Alternative:* server-held drafts. Rejected: a protocol change, and nothing is sent while the link is down.
3. **A mounted workspace reopens retained tabs.** File tabs are not restored from the server, so each folder workspace opens the files the store holds for it, in the view they were in.
4. **A close records the discard when it happens.** The panel's save registration gains `discard()`, called where the workspace removes the panel, after every question has been answered. Answering Discard alone records nothing, because a later question can still keep the panel. An unmount then retains nothing unless the draft changed afterwards. Inferring a close from the unmount itself was rejected: Dockview's removal and React's teardown order do not tell a close from a remount.

5. **A large-file ranged save checks the recorded state too.** Its offsets are only right against the file they were made on, so a revision that differs raises the choice instead of saving.

## Risks / Trade-offs

- [A touched file with unchanged content raises the choice] → Same as the existing watch behaviour; nothing is lost either way.
- [A draft of a tab whose project or folder went away stays in memory] → It is bounded by the panel's own content limits and goes with the window.
- [A restored Document view does not autosave until the next keystroke] → The tab stays marked unsaved; Save or closing it writes the draft whole when the autosave has nothing pending. The autosave writes through whichever session the panel currently holds.
- [Large-file ranged edits are offsets into the file they were made against] → A changed file raises the choice, as an external change does.
- [A new device-local copy of file contents] → None; memory only.

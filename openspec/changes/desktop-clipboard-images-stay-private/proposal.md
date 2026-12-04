## Why

When someone pastes a screenshot into a local terminal on Desktop, every other account on the machine can open it, and it stays on disk forever (#737). Desktop writes the PNG into `<tmp>/terminay-clipboard`, which on Linux is the shared `/tmp`. It creates the folder with the default mode, accepts the folder if it already exists (so another account can create it first and swap a file before its path is used), writes each image `0644`, and never deletes anything.

## What Changes

- Desktop clipboard images move from the shared temporary directory into an owner-only directory inside Terminay's own data directory (`userData`).
- The directory is created `0700` and checked before every write. Desktop refuses to write if it is a link, belongs to another account, or can be reached by group or other.
- Each image is created exclusively (never written through an existing name) with mode `0600`.
- Clipboard images older than 24 hours are deleted when Desktop starts and before each new image is written.
- The existing `<tmp>/terminay-clipboard` folder is no longer used. On start, Desktop removes the clipboard images it left there, but only when the folder is a real folder this account owns, and only regular files this account owns; it never follows a link.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: the Desktop clipboard preference order writes images into a private clipboard directory, not a temporary one, and a new requirement makes those images owner-only and deleted after 24 hours.

## Impact

- `electron/desktopClipboardImage.ts` (new module holding the write and the sweep) and `electron/main.ts` (calls it with `userData`, sweeps on start).
- Reuses `ensureScratchDirectory` from `packages/server-core/src/scratchDirectory.ts` for the owner-only check.
- Browser and remote pastes, which the server writes under its own per-account scratch root, are unchanged.
- No protocol, preload or renderer change.

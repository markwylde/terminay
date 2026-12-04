# ADR-0164: Desktop clipboard images live in an owner-only folder in its data directory for a day

Status: accepted
Date: 2026-12-04

## Context

ADR-0023 put browser clipboard images in a server-owned scratch directory and noted that Desktop already wrote its own clipboard images under `app.getPath('temp')/terminay-clipboard/`. On Linux that is the shared `/tmp`: the folder was created with the default mode and adopted if another account made it first, images were `0644`, and nothing deleted them (#737). The server's scratch directories have since become per-account and checked (`ensureScratchDirectory`), but Desktop's did not follow.

## Decision

1. **Desktop writes clipboard images under its own data directory**, `<userData>/clipboard-images`, never the system temporary directory.
2. **The directory is checked before every write** with the same rules as the server's scratch directories: created `0700`; refused if it is a link or not a directory, and on POSIX if it is owned by another account or open to group or other. On POSIX the data directory holding it must be owned by this account and not writable by group or other.
3. **Each image is created exclusively with mode `0600`.**
4. **Images older than 24 hours are deleted** when Desktop starts and before each new image is written. The sweep touches only `clipboard-*.png` regular files in that directory and never follows links.

Rejected alternatives:

- **A per-launch `mkdtemp` folder under `userData`** (suggested in #737). Inside a checked private parent a random name adds no protection, and images would scatter across one folder per launch that the sweep must walk.
- **The server's per-account scratch root (`<tmp>/terminay-<uid>`).** Safe, but `/tmp` is often a small tmpfs and is cleared at boot, and Desktop's Local paste does not go through the server.
- **Leaving cleanup to the OS.** macOS and many Linux setups never clean a folder in `userData`, so images would accumulate forever.

## Consequences

- No other account can read, pre-create, or swap a pasted screenshot.
- The folder stays bounded; a pasted path stops resolving after a day.
- Images earlier versions left in `<tmp>/terminay-clipboard` are removed at start only when that folder is a real folder this account owns; otherwise they are left for the OS cleaner rather than deleting through a folder another account controls.
- ADR-0023's server-side decisions are unchanged.

## Context

`atomicWriteConfig` is the only write path of the six MCP install targets.

## Goals / Non-Goals

**Goals:** writing keeps a symbolic link and updates its target, atomically.

**Non-Goals:** preserving hard links or ownership; changing the temporary name or
mode handling (ADR-0204 governs `writeFileAtomically` in server-core, which an
extension cannot import); changing how configs are parsed.

## Decisions

- Resolve the path with `realpath` before reading the mode and choosing the
  temporary file, so the rename replaces the target and stays on its filesystem.
- On `ENOENT`, follow the link text (`readlink`, relative to the link's real
  folder) until a path that is not a link, so a dangling link has its target
  created. The file viewer fails on a dangling link because there is nothing to
  open; an install has content to write and a missing config is created anyway.
- A dangling target creates folders only after its last `..`. Creating one the
  link steps back out of could lead the write to an existing file that was never
  read.
- The manual walk stops after 40 links, so a loop made during the walk ends.
- A resolved path that is not a regular file is refused, so a rename never
  replaces a socket or FIFO.
- Rejected: writing in place keeps the link but a failed write truncates the
  config.
- Any other resolution error, including a link loop, fails the write and leaves
  the path unchanged.

Boundary: the write follows a link the user placed in their own home, as the
server's own user, which is what reading the config already does. Install targets
are not confined to a project root, so there is no root to re-check.

## Risks / Trade-offs

- A link retargeted between resolution and rename leaves the old target written.
  The window is the same as for any other concurrent edit of the config.
- A link into a read-only store (Nix, Home Manager) now fails to install instead
  of being replaced by a local file. The link is kept, which is the safe choice.
- A dangling link with a mistyped target gets those folders created. The link
  says where the user wants the config.

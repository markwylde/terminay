# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (agent)
- Change: server-desktop-recovers-from-a-failed-start

## In-Force ADR Context Reviewed

- openspec/adr/0145-the-server-desktop-is-one-whole-screen-display-terminay-owns-reachable-only-through-a-private-socket.md: the cookie stays owner-only and never leaves the holder's files. Rewriting the entry for a new display number keeps that.
- openspec/adr/0146-the-server-desktop-is-a-server-wide-trust-domain-with-one-controlling-client.md: retry reuses `server.desktop.enable` and its existing authority checks.
- openspec/adr/0055-exclusive-ownership-by-a-process-is-a-lock-the-kernel-holds.md: a stopped failed holder releases its lock before a new one takes it, which is unchanged.
- openspec/adr/0054-a-local-socket-that-does-not-fit-the-data-directory-lives-in-an-owner-only-runtime-directory.md: the desktop directory placement is unchanged. The holder now requires that directory's parent to exist.

## Repository-Level ADRs Created

- None: these are correctness fixes within existing decisions.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude (agent)
- Change: incompatible-hello-is-answered

## In-Force ADR Context Reviewed

- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - per-connection protocol compatibility is negotiated in the hello and classified by the client; this change makes the server send the refusal that classification already expects.
- openspec/adr/0168-remote-connections-carry-only-on-screen-terminals-in-compressed-frames.md - frames are compressed only after the server hello, so the refusal is never compressed; unchanged.

## Repository-Level ADRs Created

- None: answering a refused hello with the envelope the protocol already defines is a tactical fix inside the existing handshake contract; the spec delta records the behaviour.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude (agent)
- Change: display-window-opens-only-when-asked

## In-Force ADR Context Reviewed

- openspec/adr/0145-the-server-desktop-is-one-whole-screen-display-terminay-owns-reachable-only-through-a-private-socket.md - one screen Terminay owns. Unchanged; this keeps that screen's output connected.
- openspec/adr/0146-the-server-desktop-is-a-server-wide-trust-domain-with-one-controlling-client.md - only the controlling client resizes. Unchanged.
- openspec/adr/0147-bot-and-server-desktops-share-one-remote-desktop-package-and-differ-only-in-connector-and-authority.md - one session script for both desktops, which is why one setting fixes both.
- openspec/adr/0188-a-bot-container-is-current-only-on-the-current-bot-image.md - a changed session script makes existing bot images out of date. Followed as it stands.

## Repository-Level ADRs Created

None. The change corrects a bound and a setting inside decisions already recorded.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-07
- Reviewer: Claude (with Mark Wylde)
- Change: bots-engine-controls

## In-Force ADR Context Reviewed

- openspec/adr/0092-bots-use-the-local-docker-compatible-socket.md - only local Unix sockets, the socket stays privileged, and selection creates the identity marker. A named socket follows all three.
- openspec/adr/0094-bots-attribute-engine-workloads-through-per-bot-proxies.md - unchanged. A named socket's daemon-side path comes from the same probe.
- openspec/adr/0131-an-idle-bot-takes-its-container-update-before-its-next-run.md - superseded by ADR-0188, which restates every commitment and widens point 4.
- openspec/adr/0120-bot-containers-run-under-a-terminay-apparmor-profile-that-allows-user-namespaces.md - the AppArmor part of container currency is unchanged.
- openspec/adr/0166 (anchored popups, rule 27) - Use another socket is an inline field, not a popup, so no anchoring is needed.
- ADR-0028 (no polling) - the new actions publish through the existing `bots.engine.changed` event, with no timers.

## Repository-Level ADRs Created

- openspec/adr/0188-a-bot-container-is-current-only-on-the-current-bot-image.md - a container is also out of date when its image ID differs from the current bot image, so a clean rebuild reaches existing bots.

## Notes

Using a named socket and removing the image are new operations within ADR-0092's boundary, and need no ADR of their own.

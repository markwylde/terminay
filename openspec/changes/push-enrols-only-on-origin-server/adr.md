# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: push-enrols-only-on-origin-server

## In-Force ADR Context Reviewed

- openspec/adr/0060-a-push-is-sealed-per-pairing-and-attributed-by-the-device.md - one server's key, token and count slot are reachable only by that server's origin; the change restores that invariant for windows with attached servers.
- openspec/adr/0012-pwa-framed-session-host.md - the manager frames one session origin and reads no workspace content; unchanged, and the session it frames is the only one that talks to it.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - accepts one server per window. Its `one-window-one-server` change is not yet implemented, so attached connections still exist; this change holds the push boundary until they are removed and does not conflict with it.
- openspec/adr/0011-security-trust-boundary-model.md - the push boundary is one of its listed boundaries; no new boundary is added.

## Repository-Level ADRs Created

None. The change brings the code back in line with ADR-0060 and decides nothing new.

## Notes

None.

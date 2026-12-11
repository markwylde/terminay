# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (issue #1012)
- Change: session-permission-policy-outlives-windows

## In-Force ADR Context Reviewed

- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - Server UI windows deny notification, geolocation, microphone and ambient clipboard-read permission. This change keeps that denial after a window closes, which the `null` reset broke, and refines the microphone denial to allow the main frame of a trusted application window to capture audio for dictation.
- openspec/adr/0011-security-trust-boundary-model.md - Renderer code is untrusted at every privileged boundary. The policy is decided in the main process from the requesting window and frame, never from renderer-supplied `allow` attributes.
- openspec/adr/0038-app-views-run-in-a-self-sandboxing-proxy.md - App views run in iframes inside workspace windows. The main-frame requirement keeps them from inheriting the window's dictation allowance.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - Desktop runs its packaged bundle in every window, local or remote, so every primary window is bound and shares its profile's session.
- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - The paste gate. Cleared handlers let `navigator.clipboard.readText()` bypass it; a permanent deny keeps it the only clipboard read path.

## Repository-Level ADRs Created

- openspec/adr/0196-a-session-owns-its-permission-policy.md - A session's permission policy is installed once and never cleared, and decides per requesting window and frame. Refines ADR-0005's microphone denial for the dictation main frame.

## Notes

ADR-0005 is not edited; ADR-0196 records the refinement.

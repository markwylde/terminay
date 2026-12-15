# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-15
- Reviewer: Claude
- Change: prune-browser-bundle-cache

## In-Force ADR Context Reviewed

- openspec/adr/0012-pwa-framed-session-host.md - the session origin installs the workspace into Cache Storage and its service worker may serve `/remote-app/`; kept: the active bundle stays stored, and caches outside the store's namespace are untouched.
- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - bundles are bound to their session origin; kept: pruning is keyed by the exact origin.

## Repository-Level ADRs Created

- openspec/adr/0209-browser-bundle-storage-is-best-effort-and-pruned-per-session-origin.md - the write no longer gates launch; older bundles of the same origin are deleted.

## Notes

None.

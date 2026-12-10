# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: fix-mdx-preview-admin-clients

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - project and session boundaries stay the security boundary; the fix keeps the claim as the boundary for project-scoped connections.
- openspec/adr/0048-a-connection-belongs-to-a-window-and-authority-to-a-device.md - authority belongs to the authenticated device connection, not payload identity.
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md - terminal path grants never reach MDX operations; unchanged.
- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - hosts compose the same server-core file surface; MDX follows the Git adapter's scoping rule, and a new standalone-server test calls mdx.* as this ADR requires.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change applies the existing file-surface scoping rule (claim present must match; unclaimed requires admin) to the MDX runtime adapter.

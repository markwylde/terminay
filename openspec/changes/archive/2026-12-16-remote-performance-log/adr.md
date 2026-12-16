# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (issue #1191)
- Change: remote-performance-log

## In-Force ADR Context Reviewed

- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - a window presents one server and Desktop is a protocol-blind shell, so a remote window reads its own server's measurement and never Desktop-local data
- openspec/adr/0011-security-trust-boundary-model.md - the snapshot is read-scoped and carries no identifying content
- openspec/adr/0030-automations-run-in-a-server-owned-space-with-workspace-scoped-mcp.md and its successors - automation-space sessions are withheld from connections without automations
- openspec/adr/0179-a-json-query-result-too-large-for-the-header-travels-in-the-body.md - why the session list is capped below the header limit
- openspec/adr/0028-no-polling-without-owner-approval.md - no new timer; remote values are measured on demand with Refresh

## Repository-Level ADRs Created

- openspec/adr/0211-a-server-measures-its-own-performance-on-request.md - servers answer a bounded on-request performance snapshot; the terminal sampler lives in server-core; Desktop's snapshot stays Local-only

## Notes

- The macOS traffic-light band fix is a layout correction under an existing requirement and needs no ADR.

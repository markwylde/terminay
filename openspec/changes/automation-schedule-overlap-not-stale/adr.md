# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Terminay agent (DeepSeek)
- Change: automation-schedule-overlap-not-stale

## In-Force ADR Context Reviewed

- openspec/adr/0030-automations-run-in-a-server-owned-space-with-workspace-scoped-mcp.md: automations stay server-owned; the no-overlap rule stays inside the server-owned run controller.
- openspec/adr/0031-mcp-authority-is-scope-times-user-permission-policy.md: the change adds no route and changes no authority; it only removes duplicated scheduler state.
- openspec/adr/0187-schedule-catch-up-cost-is-bounded-and-never-evaluates-every-missed-occurrence.md: also about the shared schedule engine; its bounded-catch-up decision is untouched, and this change adds no new per-occurrence work.

## Repository-Level ADRs Created

- openspec/adr/0207-the-run-controller-owns-the-schedule-no-overlap-rule.md - the run controller, not the scheduler, decides whether an automation's previous run is in progress, and any supplied controller must enforce the no-overlap rule.

## Notes

`options.automations.controller` replaces the executor entirely in
`composition.ts`, so the contract on the supplied controller is a real boundary
an embedder relies on, not a test-only detail.

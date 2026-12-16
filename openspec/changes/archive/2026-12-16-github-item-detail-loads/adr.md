# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude (agent), for markwylde
- Change: github-item-detail-loads

## In-Force ADR Context Reviewed

- openspec/adr/0029-worktree-properties-are-host-owned-typed-facts.md - forge items map to host-owned typed facts; unchanged.
- openspec/adr/0063-a-forge-extension-may-ask-the-forge-cli-for-a-token-once-never-per-refresh.md - credential lookup for the detail request is unchanged.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A GraphQL response alias inside one extension's request is a tactical fix, not a durable decision.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-11-29
- Reviewer: Claude
- Change: add-workflow-titles

## In-Force ADR Context Reviewed

- openspec/adr/0097-workflows-are-checklists-an-agent-drives-and-terminay-never-runs-a-step.md - a title is reported by the agent, changes no step, and types nothing
- openspec/adr/0128-workflow-steps-form-a-dependency-graph-and-the-plans-shape-is-derived.md - supersedes 0097 in part; unaffected
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - workflow records stay durable canonical state
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - the new tool is recorded, redacted, worded, and linked under it
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - supersedes 0134 in part; unaffected
- openspec/adr/0058-a-fact-taken-from-terminal-output-is-live-server-state-and-never-a-workspace-commit.md - labels follow the live terminal title stream

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A title is one more agent-reported field on an existing record, authorised as a step update is.

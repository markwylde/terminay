# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude
- Change: workflows-go-with-their-owner

## In-Force ADR Context Reviewed

- openspec/adr/0221-workflows-are-one-list-and-each-has-an-owner.md - decision 3, keeping a closed terminal's workflows, is replaced; the rest stands
- openspec/adr/0097-workflows-are-checklists-an-agent-drives-and-terminay-never-runs-a-step.md - deleting is not running a step
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - reach decides which workflows an id may name
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - only a corrupt copy is set aside; a failed read leaves the file
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - unreadable copies are set aside, never deleted
- openspec/adr/0219-settings-collections-open-one-level-at-a-time.md - does not cover Home

## Repository-Level ADRs Created

- openspec/adr/0228-a-workflow-is-deleted-with-its-owner.md - closing a terminal or deleting a bot deletes its workflows, and MCP reaches a workflow by its id

## Notes

Only the ADRs that bear on workflow lifetime and MCP reach are listed.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-19
- Reviewer: Claude
- Change: workflows-have-owners

## In-Force ADR Context Reviewed

- openspec/adr/0097-workflows-are-checklists-an-agent-drives-and-terminay-never-runs-a-step.md - its one-per-terminal rule is replaced; the agent still does the work and Terminay never runs a step
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - each workflow's file is written before a change is acknowledged
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - a terminal workflow stays within its terminal's reach
- openspec/adr/0128-workflow-steps-form-a-dependency-graph-and-the-plans-shape-is-derived.md - steps and dependencies are unchanged
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - a message keeps its text; the tag is only an id in it
- openspec/adr/0220-a-bot-message-widget-is-drawn-from-known-parts-never-run.md - the HTML widget stays, for what is not a set of steps

## Repository-Level ADRs Created

- openspec/adr/0221-workflows-are-one-list-and-each-has-an-owner.md - workflows are records in one list, each owned by a terminal or a bot, ended rather than deleted with a session

## Notes

Only the ADRs that bear on workflows, bot authority and bot messages are listed.

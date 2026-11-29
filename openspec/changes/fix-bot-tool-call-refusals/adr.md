# ADR Review Manifest

## ADR Review Completed

- Date: 2026-11-29
- Reviewer: Claude
- Change: `fix-bot-tool-call-refusals`

## In-Force ADR Context Reviewed

- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - in force (supersedes 0068, which supersedes 0031, which supersedes 0030). Reach is unchanged; only refusal text changes.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md and openspec/adr/0102-an-opted-in-bot-has-pixels-full-terminay-control.md - a bot's Terminay reach is unchanged.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - runtime tools stay execution-scoped.
- openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md - `outcome_report` keeps its stale-revision refusal, now against the trigger.
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - trigger actions are recorded as before.
- openspec/adr/0138-a-permitted-bot-reads-other-bots-through-allowlisted-runtime-tools.md - the inspect permission is still checked before arguments.

## Repository-Level ADRs Created

- openspec/adr/0153-a-bots-trigger-write-checks-that-triggers-own-revision.md - trigger writes check a per-trigger revision; create is guarded by name.

## Notes

The supersession graph was built from every ADR's `Supersedes` field. ADR-0030, ADR-0031 and ADR-0068 are historical context. The bodies read are those bearing on bots, triggers and MCP reach; the rest were reviewed by title. Argument refusals, always-load marking and handle wording are tactical.

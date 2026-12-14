# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Mark Wylde
- Change: memory-list-survives-oversized-file

## In-Force ADR Context Reviewed

- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md - in force for how executions run; the context block this change protects is passed to those drivers unchanged.
- openspec/adr/0151-a-bots-memory-index-loads-through-the-agents-native-memory-location.md - with ADR-0172, which partly supersedes it, governs how the index reaches a session; the index context block is untouched.
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - remember executions still get no context block.
- openspec/adr/0172-bot-work-sessions-load-the-bots-own-agent-configuration.md - not implicated beyond the index loading above.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Bounded, per-file-guarded reads through the existing confined Files helper are a tactical fix inside `BotMemories`, consistent with how index reconciliation already reads memories.

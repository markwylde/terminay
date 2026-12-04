# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (agent), for issue #827
- Change: bot-sessions-load-container-config

## In-Force ADR Context Reviewed

- openspec/adr/0067-chat-providers-may-run-agents-as-an-owner-approved-exception.md - the host-side agent chat's strict launch, which stays as it is
- openspec/adr/0089-bots-run-agents-in-their-own-container-over-acp.md - the container is the bot's boundary
- openspec/adr/0090-bots-share-only-the-hosts-auth-file-or-use-a-token.md - each bot keeps its own sessions, skills, MCP servers and settings
- openspec/adr/0151-a-bots-memory-index-loads-through-the-agents-native-memory-location.md - its API-key `--bare` case is superseded; the link itself stays
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - the remember pass keeps every tool and server off

## Repository-Level ADRs Created

- openspec/adr/0172-bot-work-sessions-load-the-bots-own-agent-configuration.md - work executions load the bot's own agent configuration beside Terminay's servers, for every sign-in way; remember executions and the host-side chat stay locked down. Supersedes ADR-0151 in part.

## Notes

- ADR-0151's memory link is kept. Settings now load, so `autoMemoryDirectory` would also work, but the link needs no settings and is already proven by the canary.

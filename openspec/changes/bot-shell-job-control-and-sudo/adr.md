# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for markwylde)
- Change: bot-shell-job-control-and-sudo

## In-Force ADR Context Reviewed

- openspec/adr/0089-bots-run-agents-in-their-own-container-over-acp.md - launcher gives each session its own process group; root-only state kept from `bot` (partly superseded here)
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - supersedes 0089's execution parts; unaffected
- openspec/adr/0094-bots-attribute-engine-workloads-through-per-bot-proxies.md - attribution is not a sandbox; the bot already controls the shared engine
- openspec/adr/0096-bot-trigger-sources-execute-in-the-owning-container.md - source commands run in sessions of their own; unchanged
- openspec/adr/0098-bot-desktop-owns-graphical-applications.md - "outside execution process groups" refined to outside agent sessions
- openspec/adr/0120-bot-containers-run-under-a-terminay-apparmor-profile-that-allows-user-namespaces.md - profile keeps `capability,`; sudo's setuid is allowed
- openspec/adr/0127-a-bots-executions-share-its-shell-and-desktop.md - gates still revoke by capability before the session ends

## Repository-Level ADRs Created

- openspec/adr/0170-a-bot-is-root-in-its-own-container-and-a-bot-session-is-a-kernel-session.md - passwordless sudo for `bot` with sudo kept in the session; terminal handover with the command in the foreground group; session-wide cleanup. Supersedes ADR-0089 in part.

## Notes

ADR-0089 and ADR-0098 are not edited.

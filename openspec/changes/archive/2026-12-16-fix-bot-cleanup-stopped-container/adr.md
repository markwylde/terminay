# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: fix-bot-cleanup-stopped-container

## In-Force ADR Context Reviewed

- openspec/adr/0089-bots-run-agents-in-their-own-container-over-acp.md - each bot's agent runs in its own server-labelled container (`terminay.server`, `terminay.bot`, `terminay.managed`); in force as modified by ADR-0091 to ADR-0094, ADR-0096 and ADR-0170.
- openspec/adr/0092-bots-use-the-local-docker-compatible-socket.md - the inspect uses the pinned engine; an unreachable or changed engine keeps the bot blocked.
- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md - execution lifecycle and confirmed process cleanup that the retry completes.
- openspec/adr/0170-a-bot-is-root-in-its-own-container-and-a-bot-session-is-a-kernel-session.md - a session's processes live only inside the running container, which is why a stopped or missing container confirms cleanup, and why a foreign container is never exec'd into as root.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The retry reads container state and ownership labels as startup reconciliation does, but fails closed on a foreign same-named container where reconciliation treats it as not created.

# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-29
- Reviewer: Antigravity
- Change: bot-chat-read-recovery

## In-Force ADR Context Reviewed

- `openspec/adr/0018-one-workspace-bundle-many-server-connections.md` keeps the hosts protocol-blind and each connection scoped to its server.
- `openspec/adr/0093-bots-communicate-through-a-durable-message-log.md` defines the bot's bounded message detail reads and incremental log cursors.
- `openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md` places action rows in the same log as messages.
- `openspec/adr/0135-bot-message-threads-live-in-the-message-log.md` puts thread changes in the bot's own message log.
- `openspec/adr/0155-missing-agent-observation-is-unknown-not-working.md` records the precedent of keeping the last observation distinct from an inference when a read gives no answer.

## Repository-Level ADRs Created

None. The fix uses the existing read-through projection and event stream.

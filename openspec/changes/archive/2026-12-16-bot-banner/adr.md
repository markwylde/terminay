# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude
- Change: bot-banner

## In-Force ADR Context Reviewed

- openspec/adr/0038-app-views-run-in-a-self-sandboxing-proxy.md - the banner page runs in this proxy; gesture-only requests are extended to the banner action
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md - the banner takes the no-network policy defined for file previews
- openspec/adr/0039-app-views-are-mirrored-from-the-controlling-client.md - not applied: a banner belongs to a bot, not a terminal, and is not mirrored
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - banner changes are events in the message log; banner actions are user messages in it
- openspec/adr/0127-a-bots-executions-share-its-shell-and-desktop.md - concurrent executions are why banner writes carry an observed revision
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - a banner action's origin is recorded by the server, not taken from the client
- openspec/adr/0138-a-permitted-bot-reads-other-bots-through-allowlisted-runtime-tools.md - banner tools act only on the calling bot
- openspec/adr/0028-no-polling-without-owner-approval.md - the bot tab follows banner changes through the existing message events cursor; no new poll

## Repository-Level ADRs Created

- openspec/adr/0180-a-bot-banner-acts-only-through-actions-its-bot-declared.md - a banner page has no network and can only fire actions its bot declared, checked by the server and posted as user messages

## Notes

- No in-force ADR is superseded.

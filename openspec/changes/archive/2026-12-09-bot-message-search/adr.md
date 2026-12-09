# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-09
- Reviewer: Claude
- Change: bot-message-search

## In-Force ADR Context Reviewed

- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - the search reads the server's durable logs and never their files from a client
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - action entries live in the log and are left out of the client search
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - supersedes 0134 in part; unaffected
- openspec/adr/0135-bot-message-threads-live-in-the-message-log.md - replies are searched in the same pass and carry their thread
- openspec/adr/0138-a-permitted-bot-reads-other-bots-through-allowlisted-runtime-tools.md - the new query is user-facing only; a bot's reach over other bots is unchanged
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - supersedes 0138 in part; results carry `authorBotId` for another bot's post
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - Desktop and browser clients run the same bundle and reach the query through the protocol; the Command Bar's existing span over attached connections is unchanged
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - the search reads logs without creating or rewriting them

## Repository-Level ADRs Created

- openspec/adr/0191-searching-lives-in-the-command-bar-and-content-is-searched-by-its-server.md - all searching is surfaced in the Command Bar, and content too large to hold in a client is searched by the server that owns it through a bounded query

## Notes

The cross-bot query reuses `BotMessageStore`'s matching and bounds; it adds no authority beyond what `bots.messages.list` already grants a client with bot authority.

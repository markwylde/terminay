# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for Mark Wylde)
- Change: bot-agent-tab

## In-Force ADR Context Reviewed

Depth of review: every ADR from 0001 to 0164 was screened by title; the four below, which name the bot Profile or its sign-in and access settings, were read in full.

- openspec/adr/0091-bots-sign-in-with-their-own-credential.md - decision 5 has a refusal name where to sign in; it names Configure › Profile › Sign-in, the place at the time. The decision (a refusal that names the sign-in setting) stands; only the setting's tab changes, so no superseding ADR is needed.
- openspec/adr/0095-claude-bots-sign-in-through-their-own-cli.md - device sign-in still runs only in the bot's container and is recorded only on success; the Sign-in card never claims it from the client.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - the owner's opt-in and the copy stating the reach move with the switch to the Agent tab, unchanged.
- openspec/adr/0138-a-permitted-bot-reads-other-bots-through-allowlisted-runtime-tools.md - Inspect other bots stays an explicit owner switch, applied at once.
- Screened by title and not engaged: every other ADR from 0001 to 0164. The change rearranges renderer settings across two Configure tabs of one bot and changes refusal wording; it crosses no host, server, credential or security boundary.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The highest ADR sequence number in use is 0164.

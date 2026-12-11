# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude
- Change: redact-bot-banner

## In-Force ADR Context Reviewed

- openspec/adr/0180-a-bot-banner-acts-only-through-actions-its-bot-declared.md - the banner's storage, actions and server checks; this change adds redaction on the write path without changing that decision.
- openspec/adr/0091-bots-sign-in-with-their-own-credential.md - per-bot credential leases are the source of the token values redacted here.
- openspec/adr/0095-claude-bots-sign-in-through-their-own-cli.md - amends ADR-0091's supported Claude credential methods; leases still come from the bot's own sign-in.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - execution-bound relay secrets are injected values that banner writes must redact too.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - message-log writes are redacted before storage; banners follow the same rule.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change applies the existing terminay-bots redaction requirement to banner writes; it introduces no new pattern.

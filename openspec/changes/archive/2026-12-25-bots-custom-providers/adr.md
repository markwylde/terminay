# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-25
- Reviewer: Claude (agent)
- Change: bots-custom-providers

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - client input is untrusted; the address comes from the saved bot.
- openspec/adr/0091-bots-sign-in-with-their-own-credential.md - the key is the bot's own.
- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md - the host owns launch arguments and environment.
- openspec/adr/0151-a-bots-memory-index-loads-through-the-agents-native-memory-location.md - its pinned settings stay.
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - a remember pass uses the provider with tools off.
- openspec/adr/0170-a-bot-is-root-in-its-own-container-and-a-bot-session-is-a-kernel-session.md - the key is readable inside the bot, as any token is.
- openspec/adr/0165-a-forge-credential-goes-only-to-a-host-the-user-configured.md - same rule for the provider key.
- openspec/adr/0172-bot-work-sessions-load-the-bots-own-agent-configuration.md - Terminay's address is pinned over the bot's settings.
- openspec/adr/0225-nothing-caps-a-width.md - no width cap in the new controls.

## Repository-Level ADRs Created

- openspec/adr/0237-a-custom-provider-key-is-bound-to-the-address-it-was-entered-for.md

## Notes

None.

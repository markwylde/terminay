# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (agent)
- Change: bot-startup-cleanup-per-bot

## In-Force ADR Context Reviewed

- openspec/adr/0170-a-bot-is-root-in-its-own-container-and-a-bot-session-is-a-kernel-session.md - session cleanup ends kernel sessions as root in the bot's own managed container; the retry keeps that and the fail-closed container check.
- openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md - startup waits are not resumed; refusals are reported with their cause. Unchanged.
- openspec/adr/0099-a-bot-is-woken-by-its-own-failures-never-by-a-failures-failure.md - failure follow-ups; they now resume per bot once its cleanup is confirmed.
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - mention hand-overs; a refused bot is reported unreachable as before.
- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md - the `terminay-run` helper that ends session process groups; used as is.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Scoping startup cleanup per bot is a correctness fix inside the bot service; it does not change a boundary or a pattern other changes depend on.

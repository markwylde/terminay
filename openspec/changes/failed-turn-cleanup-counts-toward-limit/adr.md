# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude
- Change: failed-turn-cleanup-counts-toward-limit

## In-Force ADR Context Reviewed

- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md - the host owns supervised process lifecycle and confirmed cleanup; unchanged
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - an unconfirmed cleanup counts toward the bot's cleanup-failure block for every execution; this change makes failed turns follow it too
- openspec/adr/0099-a-bot-is-woken-by-its-own-failures-never-by-a-failures-failure.md - the blocking execution has cause `engine` and wakes no failure execution; unchanged by this fix
- openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md - startup permits, failure classification and the failed turn's own reason; this change keeps that reason and releases the permit before the kill
- openspec/adr/0170-a-bot-is-root-in-its-own-container-and-a-bot-session-is-a-kernel-session.md - cleanup ends the session's kernel session; unchanged

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

This is a bug fix that brings the failure path in line with the existing cleanup-failure counting contract in `terminay-bots`.

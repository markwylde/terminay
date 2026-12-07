# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (OpenSpec propose workflow), for markwylde/terminay
- Change: native-gate-tolerates-slow-exit

## In-Force ADR Context Reviewed

- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md — the conformance gate runs the real pinned CLIs in the bot image; a successful exit alone is insufficient evidence, which this change honors by asserting on the completed turn.
- openspec/adr/0170-a-bot-is-root-in-its-own-container-and-a-bot-session-is-a-kernel-session.md — the checks keep running inside the bot container as `bot` in `/home/bot`; unchanged.
- openspec/adr/0172-bot-work-sessions-load-the-bots-own-agent-configuration.md — the Claude Code check's launch/config expectations are unchanged.
- openspec/adr/0025-agent-sessions-come-from-a-machine-wide-detection-library.md — reviewed; not affected by this test-harness change.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

This change is test-harness policy: it changes how the native-gate checks decide success (the completed turn, with a bounded grace before the process is killed) and how a timeout is reported. It crosses no security or architectural boundary and keeps the real pinned CLIs as the evidence, so no new durable ADR was warranted.

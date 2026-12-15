# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-15
- Reviewer: Claude (agent)
- Change: bot-panels-keep-up-with-streaming

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - renderer-only change; no privileged boundary is crossed.
- openspec/adr/0028-no-polling-without-owner-approval.md - the trailing read follows a server change; nothing reads on a timer without one.
- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - each panel's reads stay on its server's own client; no host or protocol change.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - governs the workspace document; `ServerBots.revision` is the bots projection's coarse change signal, which this change stops treating as a reason to cancel.

## Repository-Level ADRs Created

- openspec/adr/0209-a-bot-panel-re-reads-for-server-changes-through-one-live-read-controller.md - revision-driven bot panel reads are throttled with trailing delivery and a sequence guard through one controller.

## Notes

None.

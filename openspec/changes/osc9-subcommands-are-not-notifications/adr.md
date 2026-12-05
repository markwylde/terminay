# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: osc9-subcommands-are-not-notifications

## In-Force ADR Context Reviewed

- openspec/adr/0056-terminal-output-reaches-workspace-state-only-as-sanitised-display-text.md - terminal output stays untrusted data; the parser only emits fewer signals.
- openspec/adr/0061-a-notification-is-a-server-owned-record-published-after-a-settle-period.md - notifications are still raised from reduced activity; only their input narrows.
- openspec/adr/0104-a-notification-is-acknowledged-only-by-what-the-user-does.md - acknowledgement is unchanged.
- openspec/adr/0051-terminay-observes-agents-and-does-not-instrument-them.md - the parser still only observes output.

## Repository-Level ADRs Created

- None: narrowing which OSC 9 payloads count as notifications is a parsing rule within the existing activity-signals contract, not a durable architectural decision.

## Notes

None.

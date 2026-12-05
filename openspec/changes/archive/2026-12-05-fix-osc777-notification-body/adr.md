# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: DeepSeek (agent)
- Change: fix-osc777-notification-body

## In-Force ADR Context Reviewed

- openspec/adr/0056-terminal-output-reaches-workspace-state-only-as-sanitised-display-text.md - terminal output stays untrusted data decoded into typed signals; the decoder only keeps more of a free-text body.
- openspec/adr/0061-a-notification-is-a-server-owned-record-published-after-a-settle-period.md - notifications are still server-owned records raised from reduced activity; only the body text is completed.
- openspec/adr/0104-a-notification-is-acknowledged-only-by-what-the-user-does.md - acknowledgement is unchanged.
- openspec/adr/0051-terminay-observes-agents-and-does-not-instrument-them.md - the parser still only observes output.

## Repository-Level ADRs Created

- None: preserving semicolons in an OSC 777 body is a parsing rule within the existing activity-signals contract, not a durable architectural decision.

## Notes

None.

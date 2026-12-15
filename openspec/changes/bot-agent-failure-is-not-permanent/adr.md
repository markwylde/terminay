# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-15
- Reviewer: Claude (issue #1249)
- Change: bot-agent-failure-is-not-permanent

## In-Force ADR Context Reviewed

- openspec/adr/0109-terminay-reports-execution-failures-as-facts-and-the-bot-judges-them.md - the agent check keeps its blocking `agent` cause and is not retried inside the execution. Recovery comes from the next execution's check, which now asks the runtime again.
- openspec/adr/0011-security-trust-boundary-model.md - no boundary crossed. The change stays inside the extension child's runtime wrapper and a server message.

## Repository-Level ADRs Created

- openspec/adr/0208-a-failed-bot-agent-call-fences-until-status-answers.md - a failed call fences models and launch. Status always probes, and a valid answer lifts the fence. A failure is never permanent for an activation.

## Notes

- None.

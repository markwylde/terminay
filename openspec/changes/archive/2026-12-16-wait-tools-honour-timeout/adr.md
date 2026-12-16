# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (Opus 5.5)
- Change: wait-tools-honour-timeout

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the control socket is a trust boundary; this change only alters how long a validated wait may stay in flight, not what it may reach.
- openspec/adr/0028-no-polling-without-owner-approval.md - the waits stay event-driven (inactivity and activity subscriptions with one timer); no polling is introduced.
- openspec/adr/0041-liveness-deadlines-count-only-time-the-measurer-was-running.md - concerns liveness deadlines, not request deadlines; no conflict.
- openspec/adr/0031-mcp-authority-is-scope-times-user-permission-policy.md - approvals hold the request deadline; resuming after an approved wait re-arms the wait's own deadline.
- openspec/adr/0108-every-server-host-composes-one-mcp-host-with-no-opt-outs.md - the fix lives in the one shared `host.ts`, so Desktop and the standalone server both get it.
- openspec/adr/0178-waiting-on-an-agent-has-no-deadline-it-is-watched-by-reminders-and-steering.md - that is the server waiting on an agent; these are caller-bounded MCP waits on a terminal, which keep a bound.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The shared maximum and per-wait deadline are captured as requirements in the mcp-server spec.

## Notes

The endpoint keeps `holdDeadline` for operations bounded by a user's lifecycle (approvals, tool-list watch); waits instead get a request-derived deadline so the endpoint always keeps a backstop.

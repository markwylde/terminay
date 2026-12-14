## Context

`AutomationRunLog.list(automationId)` returns one automation's runs **newest
first** (it sorts by `startedAt` descending). The MCP operations layer was
written against the older assumption that the log is oldest first, so it reads
from the wrong end:

- `list()` takes `runLog.list(id).at(-1)` for `last_run` — with a newest-first
  list, `.at(-1)` is the **oldest** run.
- `runs()` takes `runLog.list(id).slice(-page).reverse()` — with a newest-first
  list, `slice(-page)` selects the **oldest** `page` runs, then reverses them to
  oldest first, the opposite of the documented "newest first".

Boundary crossed: none. The change is confined to the server-owned MCP
operations for automations; the run log's stored order, the MCP permission gate
and the client wire protocol are untouched.

## Goals / Non-Goals

**Goals:**
- `list_automations` reports the most recent run's outcome and start time.
- `list_automation_runs` returns the most recent runs, newest first, bounded by
  the requested page size.

**Non-Goals:**
- Changing `AutomationRunLog.list()` itself. Its newest-first order is relied on
  by the client wire (`protocol.ts` `listRuns`), which renders runs newest first.
- Changing the stored order of the run log or its retention.
- `AutomationRunLog.latest()`, which reads raw stored order and is used by the
  executor's loop guard, not the MCP surface.

## Decisions

**Read from the newest end of the already-sorted list.** `last_run` becomes
`runLog.list(id).at(0)` and the page becomes `.slice(0, page)`, dropping the
`.reverse()`. This is the smallest change that matches the documented contract
and keeps a single source of ordering truth (`runLog.list`). Alternative
considered: sort again in the MCP layer — rejected as a second, divergent
ordering rule.

## Risks / Trade-offs

- [A caller relied on the buggy oldest-first page] → the tool description has
  always said "newest first", so no caller could have relied on it; the page
  boundary change is the fix, not a break.
- [The stored order and the `list()` order diverge for same-timestamp runs] →
  `list()` already breaks ties by `runId`; the MCP layer now inherits that,
  where before it took the raw opposite end.
- [`AutomationRunLog.latest()` takes the last run in stored order while `list()`
  sorts by `startedAt`] → for runs whose start times are out of insertion order,
  the executor's loop guard (which uses `latest()`) and the MCP `last_run` (now
  from `list()`) can name different runs. Both are server-owned and the loop
  guard is deliberately about the most recently *recorded* run, so this is
  accepted; making `latest()` sort would be a separate change.

## Migration Plan

Server-side fix shipped in a normal release. Rollback is a revert. No stored
state, protocol or permission change.

## Open Questions

None.

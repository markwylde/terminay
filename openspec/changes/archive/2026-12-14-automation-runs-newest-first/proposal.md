## Why

`list_automations` reports the wrong run as an automation's last run, and
`list_automation_runs` returns the wrong runs: it promises "most recent runs,
newest first" but returns the oldest runs, oldest first (issue #1058). An agent
that reads the run log to decide whether an automation is healthy is told the
opposite of the truth: five runs where the first failed and the fifth succeeded
report `last_run.outcome: "failed"`, and a two-run page returns runs 1 and 2
rather than 5 and 4.

## What Changes

- `list_automations` reports the **most recent** run's status, outcome and start
  time as `last_run`, not the oldest.
- `list_automation_runs` returns the **most recent** runs, newest first: a
  `limit` of 2 returns the two newest runs, newest first.
- A regression test records more runs than a page holds and asserts both the
  reported last run and the page ordering, on the unchanged code first.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: the `Automation management tools` requirement states that
  `list_automations` reports the most recent run and that `list_automation_runs`
  returns the most recent runs, newest first, bounded by the page size.

## Impact

- `packages/server-core/src/automationService/mcp.ts` — `list()` uses
  `runLog.list(id).at(-1)` where the log is newest first; `runs()` uses
  `.slice(-page).reverse()`. Both are corrected to read from the newest end.
- `packages/server-core/test/automation-mcp.test.mjs` — new regression test,
  tagged `// @covers mcp-server: Automation management tools`.
- No API shape, protocol, persistence or permission changes: the MCP tool
  field names and the run log's stored order are unchanged.

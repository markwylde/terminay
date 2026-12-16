## Why

An agent that asks `wait_for_idle` to wait three minutes gets a `timeout` error after two, and one that asks for `{seconds: 30, timeout: 5}` on a busy terminal is blocked for two minutes and then given an error instead of `idle: false` after five seconds (#1059). The production adapter never reads `timeout`, and the control endpoint aborts every request at its fixed 120 s deadline; only approvals and the tool-list watch hold that deadline. The three layers also disagree on the longest wait: the stdio schema allows 3600 s, the dispatcher 900 s, the endpoint 120 s. `wait_for_command` and `wait_for_attention` on adapters that support them are cut off by the same 120 s deadline.

## What Changes

- The server host's `wait_for_idle` honours `timeout`: when it elapses before the terminal has been quiet for `seconds`, the call returns `idle: false` (with `timedOut: true`) rather than waiting on.
- A wait with no `timeout` is bounded by the maximum wait and returns its not-reached result when that elapses.
- The control endpoint gives `wait_for_idle`, `wait_for_command` and `wait_for_attention` a request deadline that covers the wait: the caller's `timeout` (or the maximum wait) plus the ordinary request deadline as a backstop, instead of the fixed 120 s.
- Pending waits draw on a concurrency pool of their own (32 across connections), so a wait held for up to the maximum cannot use up the slots every other operation needs.
- One maximum wait, 900 s, is shared by the stdio tool schema, the dispatcher, the terminal adapter and the endpoint. The stdio schema no longer advertises waits the dispatcher would reject, and the wait tools' descriptions state the bound and the not-reached result.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: adds "Bounded waits": a wait returns its not-reached result when its `timeout` (or the shared 900 s maximum) elapses, the request deadline never ends a wait before that, and one maximum applies at every layer.

## Impact

- `apps/terminay-server/src/mcp/host.ts` (production `wait_for_idle`).
- `apps/terminay-server/src/mcp/controlEndpoint.ts` (per-operation deadline, shared maximum constant).
- `apps/terminay-server/src/mcp/dispatcher.ts`, `terminalAdapter.ts`, `stdio.ts` (use the shared maximum).
- Tests in `apps/terminay-server/test/control-endpoint.test.mjs`, `mcp-host-terminal-boundaries.test.mjs` and `stdio.test.mjs`.
- One additive result field: the server host's `wait_for_idle` now carries `timedOut`, as the terminal adapter's waits already do. `timeout` was already accepted; values above 900 s were already rejected by the dispatcher.

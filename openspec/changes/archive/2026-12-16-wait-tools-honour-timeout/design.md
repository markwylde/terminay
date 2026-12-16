## Context

A wait call crosses three layers before it reaches terminal state: the stdio MCP server validates it against a zod schema (`MAX_WAIT_SECONDS = 3600`), the control endpoint carries it over the local control socket under a fixed request deadline (`CONTROL_REQUEST_TIMEOUT_MS = 120_000`), and the dispatcher validates it again (`DEFAULT_MAX_WAIT_SECONDS = 900`) before calling the bound adapter. The server host's adapter (`host.ts`) implements `wait_for_idle` with `TerminalService.waitForInactivity(seconds)` and never reads `timeout`. The terminal adapter (`terminalAdapter.ts`) implements all three waits over the activity service and does honour `timeout`, but its result is still cut off by the endpoint's 120 s deadline.

The endpoint already lets an operation suspend its deadline through `context.holdDeadline()`; approvals (`permissionGate.ts`) and the tool-list watch (`appWindowAdapter.ts`) use it because their own lifecycle bounds them.

Boundary crossed: the control-socket request boundary between the stdio MCP process and the server (ADR-0011's trust model). Nothing here widens what a caller can reach; it only changes how long a validated wait request may stay in flight.

## Goals / Non-Goals

**Goals:**
- `wait_for_idle` in the server host honours `timeout` and returns `idle: false, timedOut: true` when it elapses.
- No wait is ended by the ordinary request deadline before its own bound.
- One maximum wait (900 s) at the stdio schema, endpoint, dispatcher and terminal adapter.

**Non-Goals:**
- Implementing `wait_for_command` / `wait_for_attention` in the server host (they stay `unsupported_op`, reported through `get_mcp_capabilities`).
- Changing the deadline for any non-wait operation.
- Changing the ordinary in-flight limits: a held wait still counts against the per-connection limit, and the shared total of 64 stays for every other operation (waits get a pool of their own, below).

## Decisions

1. **The endpoint chooses a wait's deadline from the request, not the adapter.** For `wait_for_idle`, `wait_for_command` and `wait_for_attention` the endpoint arms its deadline at `ceil(bound × 1000) + requestTimeoutMs`. `bound` is `params.timeout` when it is a finite positive number no greater than the maximum, and the maximum when `timeout` is absent. Any other `timeout` is one the dispatcher rejects at once, so it gets the ordinary deadline. The endpoint does not itself reject; the stdio schema and the dispatcher do. When an approval holds the deadline (`holdDeadline`), resuming re-arms the same wait deadline, not the ordinary one. Every adapter's wait is then covered, whether or not it calls `holdDeadline`.
   *Alternative:* have each adapter call `holdDeadline()` and enforce its own timer, as approvals do. Rejected as the only mechanism: a held deadline is unbounded at the endpoint, so a wait adapter that forgot its timer would hold a request slot forever. Computing the deadline at the endpoint keeps a hard backstop. The ordinary deadline is added as grace so the adapter's own not-reached result always wins the race.

2. **The host adapter enforces `timeout` itself.** `waitForIdle` starts `waitForInactivity` first, then a timer of `timeout ?? maximum` seconds; when the timer fires it yields one turn (`setImmediate`) before declaring the timeout, so an inactivity wait due at the same instant (`seconds === timeout`, or `seconds: 900` with no timeout) wins on a quiet terminal. On timeout it aborts the inactivity wait through a linked `AbortController` and returns `{ terminal, idle: false, timedOut: true }`; on success `{ terminal, idle: true, timedOut: false }`, the shape the terminal adapter already returns. Caller cancellation still rejects as cancelled and clears the timer. The timer is the global one: host tests use sub-second real bounds, and the 900 s default is exercised at the endpoint with its injectable clock.

3. **One exported constant.** `CONTROL_MAX_WAIT_SECONDS = 15 * 60` is exported from `controlEndpoint.ts` and used by the endpoint, the dispatcher default, the terminal adapter default and the stdio schema. 900 s was chosen over 3600 s because the dispatcher already rejects anything longer, so no working call loses capability, and a 15-minute ceiling keeps a held request slot short.

## Risks / Trade-offs

- [`maxWaitSeconds` stays an option on the dispatcher and terminal adapter, so a host could configure a different maximum than the endpoint] → production hosts never set it; it exists for tests, and the default for both is the shared constant.
- [An invalid wait may still prompt under Ask Permission before the dispatcher rejects it] → unchanged from every other operation; out of scope.

- [A wait now occupies a control request slot for up to ~17 minutes rather than 2, so pending waits could fill the shared 64-slot pool and lock every other caller out] → waits are counted in a pool of their own (`CONTROL_MAX_WAITS_IN_FLIGHT_TOTAL`, 32) instead of the shared total, the way the held tool-list watch is kept out of it; they still count against the per-connection limit, and cancel or revocation still ends them.
- [The stdio schema rejects 900 < timeout ≤ 3600 earlier] → those calls already failed with `bad_request` in the dispatcher; the schema now reports it before the round trip.
- [Fractional `timeout` values] → accepted as before (positive finite numbers); tests use 0.2 s to keep them fast.

## Migration Plan

No data or protocol migration. Rollback is reverting the change.

## Open Questions

None.

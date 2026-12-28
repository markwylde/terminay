## Context

The public Stop operations delegate to the server's run controller
(ADR-0207). Launch preparation awaits filesystem and profile lookups before
spawning. Write text awaits delivery of its text before asking the same subject
session to accept Enter. The shared terminal input adapter may also queue a write
behind another writer on that session.

## Goals

- Let Stop succeed while a Write text action or launch preparation is waiting.
- Keep subject identity and scope checks at the existing input boundary and
  keep process lifecycle and panel placement under the server.

## Non-Goals

- Changing the delivery behavior of a step already handed off to the Macro
  runner. Stop still uses the runner's cancellation for an active Macro.

## Decisions

- Keep Stop on the active run. Check it after deferred preparation, before
  acting, and in error paths. Apply it after the final text write too, including
  runs without Enter. Finish through the existing run log and audit path so
  observers see the same outcome. Waiting for all the underlying work in Stop
  would couple the acknowledgment to unrelated lookups and writers.
- Give the server-side input adapter an optional cancellation signal for Write
  text. Reject pre-aborted writes before queue or sequence bookkeeping. On abort,
  remove an unclaimed write, release its byte budget and reject with the abort
  reason. Remove its abort listener when dispatch claims the item. The caller
  interprets a stopped run as stopped even if the write throws. Checking only in
  the executor or at dequeue would leave canceled input queued behind other
  writers. The terminal.input wire contract and authority checks stay the same.
- Check cancellation before calling the terminal service to spawn. For a
  creation already issued to the PTY backend, public Stop waits for creation
  and panel placement, then uses the usual kill path. Preserve the running
  terminal's panel and keep-terminal settings (ADR-0071) and holder ownership
  (ADR-0116). Killing only after acknowledging Stop leaves a window in which a
  holder can still start the process. Document this guarantee on the shared
  controller contract used by workspace and MCP operations.
- Keep explicit Stop and disposal distinct, so canceled preparation records
  stopped for explicit Stop and skipped with `executorUnavailable` on disposal
  alone. When a Write text action has delivered input, disposal stops it and
  records stopped. Disposal cancels subject work and kills known processes
  without joining incomplete creates, so terminal shutdown retains ownership
  of bounding that wait. Keep observing exits for issued launches until each
  creation fails or its terminal exits, so a late terminal follows the usual
  run completion and panel cleanup.

## Risks and Trade-offs

- A process that ignores the kill remains visible and in progress until exit.
  Keep the existing panel and timeout handling for an issued launch.
- A public Stop can be delayed by a creation already issued to the PTY backend.
  Join only that operation and use the terminal service's existing kill path.
  Server shutdown uses its own bounded wait for pending spawns.

## Migration Plan

Deploy with the existing Stop operations and run history format.

## Open Questions

None.

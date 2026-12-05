## Context

`AutomationExecutor.fire()` (server-core) admits a run by comparing `running.size` with `maxConcurrentRuns`, then dispatches to `startCommand()` or `startSubjectAction()`. Those add the run to `running` only inside `begin()`, after awaiting the home directory and the run log's `record()`. The trigger module dispatches fires without awaiting each other, so every fire in a burst passes the check before any of them is counted. Reproduced: ten concurrent fires with a bound of eight leave ten runs in progress.

The change stays inside the server-owned automation executor (ADR-0030: automations run in a server-owned space). It crosses no security, protocol, or persistence boundary.

## Goals / Non-Goals

**Goals:**
- The server-wide bound on runs in progress holds for any interleaving of `fire()` calls.
- A slot is never counted twice, so a burst never skips a run that fits under the bound.

**Non-Goals:**
- The schedule no-overlap check (`previousRunStillRunning`). It has the same check-then-await shape, but `scheduler.ts` already prevents overlap: it records the automation in its `inFlight` map synchronously before awaiting `controller.start`.
- The automation-space terminal limit (50). `liveAutomationTerminalCount` also counts kept and MCP-opened terminals, so with 43–49 live terminals concurrent starts can still each pass the check. The reserved slot bounds that overshoot to at most seven terminals; closing it needs pending-terminal accounting in the workspace and is left for its own change.
- Queueing over-limit runs instead of skipping them; the spec says they are skipped.

## Decisions

- **Reserve synchronously with the check.** `fire()` checks `running.size + reservedSlots` against the bound and increments `reservedSlots` in the same synchronous step. Alternative: move the check into `begin()` after `record()` — rejected, because by then the run log already holds a `running` entry that would have to be rewritten as skipped, and the home-directory await is still before it.
- **Hand the reservation over, don't double count.** The reservation is a per-fire token passed to `begin()`, which releases it in the same synchronous step that adds the run to `running`. Alternative: a counter released only when the start path returns — rejected, because a run would count twice between `begin()` and the end of its start, which could skip runs that fit under the bound.
- **Free a slot before logging a start that ends without a run.** A start can still end in `skip()` or `finishImmediately()` after reserving (no home folder, automation space unavailable or full, subject gone). Those paths release the token before awaiting the run log, so other fires in the burst never see a slot held by a start that will not run. `fire()` also releases it in a `finally`, so a throw cannot leak it; release is idempotent.
- **Nothing awaited between check and reservation.** The check stays after `await runLog.load()`, immediately followed by the reservation.
- **A start that reaches `begin()` after `dispose()` does not spawn.** `dispose()` stops only the runs in `running` when it is called. A reserved start still awaiting the run log would otherwise spawn a shell that is never stopped. After `begin()` the start paths recheck `disposed` and finish the run as skipped (`executorUnavailable`) before acting.

## Risks / Trade-offs

- [A path that reaches neither `begin()` nor the `finally` leaks a slot] → the release is in a `finally` around the whole dispatch, and the token makes release idempotent.
- [The `concurrencyLimit` reason says "8 automation runs were already in progress" though some may still be starting] → accepted; a reserved start is about to be in progress, and the reason's wording is unchanged for users.
- [`runningCount` still reports only runs counted in `running`] → it is a test-and-diagnostics getter; reserved slots are short-lived and not runs yet.

## Context

Issue #1717 is reproduced against `8c92b5102` in `reproduction.md`. `fire()` reserves a global slot before awaiting `begin()`, but `isRunning(id)` sees only the active map populated after the initial history commit. A manual start pending that commit is invisible to the schedule's no-overlap decision.

The architectural boundary is the server-owned run controller: admission, terminal lifecycle and persistence stay in server-core. The scheduler and renderer acquire no state or authority. ADR-0207 assigns the no-overlap decision to this controller.

## Goals / Non-Goals

**Goals:** Cover the entire admitted-start interval for no-overlap, release failed starts, and preserve the server-wide limit and existing run lifecycle.

**Non-Goals:** Changing manual-run overlap policy, schedule evaluation, persistence semantics, protocol, or UI.

## Decisions

1. Keep the admission reservations as a set of individual slot objects carrying their automation IDs, replacing the numeric global counter. Its size enforces the same global bound; `isRunning(id)` checks these slots as well as active runs. A set of IDs alone would lose multiplicity when two allowed manual runs share an automation; a second per-automation counter would duplicate state. Scanning the bounded slot set avoids both problems.
2. Reserve in the same synchronous admission step as the existing checks, before any start write. Transfer the slot to the active map synchronously after the initial commit. Slot deletion is idempotent, so `begin()`, skip paths and `fire()`'s `finally` safely release only that start's reservation. A rejected initial commit releases it in `finally` without requiring a run-log change event.
3. Keep schedule-only refusal and its existing `previousRunStillRunning` reason. Manual starts and unrelated automation IDs retain their current admission rules. `runningCount` continues reporting only active runs that can be stopped by run ID; admission and `isRunning` include starts still waiting for their first log entry. Document this distinction and the pending-start interval in `AutomationRunController` for supplied controllers.
4. Use the process-backed executor fixture, a held real backend commit, and an observed schedule decision before release for the regression. Prove failed-initial-commit recovery with a subsequent scheduled run, and exercise overlapping manual reservations so releasing one never frees another. Cover user, trigger and MCP start origins, unrelated automation IDs, and assert `isRunning` clears after shutdown. Use the real failing backend, not a stub of `record()`.

## Risks / Trade-offs

- A failed backend commit already leaves the in-memory history entry marked running because the run log mutates before committing → document this existing persistence limitation and use live controller state for admission; transactional history recovery is outside issue #1717. The recovery test uses the real backend failure and does not infer liveness from that entry.
- A leaked reservation could strand an automation or consume global capacity → retain unconditional `finally`, idempotent deletion, and tests for failed commits and shutdown.
- A gap or double count during transfer could admit duplicates or reject valid work → keep transfer synchronous and run existing burst/global-limit regressions.
- Slow CI process cleanup can make race tests unreliable → gate on explicit promises with bounded waits, release gates in `finally`, and stop real fixture processes during cleanup.

## Migration Plan

No persisted state or migration. Deploy with the server build; rollback is the code revert.

## Open Questions

None. The design implements ADR-0207 without revisiting an accepted decision.

## Delivery

The user requires stopping after PR CI is green. Spec sync and archive are deferred to a separate archive PR after the bot reports the implementation merged; no archive is performed during this implementation workflow.

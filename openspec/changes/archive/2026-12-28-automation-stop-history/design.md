## Context

The server run log stores each run from its initial entry through its final
outcome. Both protocol and MCP Stop resolve the entry before calling the
controller. In the regression, the 100th skipped occurrence pushes the entry
for an active process out of the log.

## Goals / Non-Goals

**Goals**

- Keep the live run in the server's full history and stoppable by its original ID.
- Record the final outcome and preserve the production limit of 100 entries per automation.

**Scope**

- MCP's latest-run summary and bounded list retain their existing ordering and page size.
- Protocol authorization, the MCP approval description, and the controller's ownership of process lifecycle remain the server boundary for Stop.

## Decisions

After inserting or updating an entry in the run log's serialized write, evict
the first finished entry in original insertion order until the log fits.
Finished entries include skipped occurrences. Completing a run replaces its
entry in place, so completion at the limit needs no extra slot.

The default controller allows at most eight live runs across the server. If
an injected limit leaves only live entries over capacity, end the eviction
pass and trim again on the next record. A run that finishes during such
overflow becomes eligible for eviction on that write.

A separate live lookup would require coordinating history reads and two Stop
paths with the controller. Keeping one entry for each live run preserves the
protocol `automations.stop` lookup and the MCP approval and Stop lookups before
they reach the controller. The log's serialized write still owns persistence.

## Risks / Trade-offs

- A run that has finished becomes eligible for eviction at its original
  position. A later occurrence may therefore evict the stopped outcome.
- Age-based retention applies when a run finishes, including a stopped run
  that started before the keep-history cutoff.
- Restart still closes entries that were in progress when the server stopped.

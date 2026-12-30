# ADR-0245: Unattached terminal query replies belong to the server

Status: accepted, supersedes ADR-0095 in part
Date: 2026-12-29
Supersedes: ADR-0095 (decision 3, only for scoped replies by the owning server)

## Context

A controller renders live PTY output and answers queries against its xterm state. Background programs can query before a controller exists. Checkpoint state may already omit the query by the time a controller appears, and a replay may still contain it.

## Decision

Select the reply owner from the live output route. Delegate to the exact controlling attachment when it receives the bytes. Otherwise the live server can answer from its ordered headless emulation and write only to the originating PTY. Restoration, replay, holder emulation, and read-only emulation do not delegate reply authority.

Carry the live reply decision with output so observer takeover and asynchronous parsing cannot change it. The renderer's lease continues to gate writes from that connection. The server's reply path bypasses events reserved for user input.

## Consequences

The controller's live responses stay local to its emulator. Programs also receive supported replies with no controller. The server cannot safely reissue a query after losing a controller whose write outcome is unknown. Checkpoint maintenance and session holders retain their bounds and isolation.

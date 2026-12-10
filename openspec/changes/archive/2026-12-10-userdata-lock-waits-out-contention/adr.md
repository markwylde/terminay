# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent), for issue #1089
- Change: userdata-lock-waits-out-contention

## In-Force ADR Context Reviewed

- openspec/adr/0055-exclusive-ownership-by-a-process-is-a-lock-the-kernel-holds.md: governs this change. The claim is still a kernel-held lock from an exclusive SQLite transaction. The busy wait decides only how long an attempt waits for another starter's transient lock, never who owns the root. A wait that expires is a refusal, never an unlocked start (decision 5).
- openspec/adr/0002-sqlite-state-repository.md: `node:sqlite`'s `timeout` option is SQLite's own busy timeout. No native module is added.
- openspec/adr/0011-security-trust-boundary-model.md: the lock stays in the Electron main process, with no renderer or preload surface, and the boundary is unchanged.
- openspec/adr/0028-no-polling-without-owner-approval.md: the busy wait retries only after `SQLITE_BUSY` and stops at a deadline. That is a bounded retry after a failure (decision 3), not a poll.
- openspec/adr/0036-five-minute-ci-budget-with-parallel-gates-and-eighteen-shards.md: the lock suite runs about 22 s longer in the fast gate. design.md records this trade-off.

## Repository-Level ADRs Created

- None. This change introduces no major durable architectural decision.

## Notes

The standalone server's lease and the server desktop holder make the same single-attempt `BEGIN EXCLUSIVE`. The pull request flags them for a follow-up.

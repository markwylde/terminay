# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-08
- Reviewer: Claude (for Mark Wylde)
- Change: standalone-tests-leave-nothing-running

## In-Force ADR Context Reviewed

- openspec/adr/0035-detached-session-holder-owns-ptys.md - the session holder outlives the server by design; tests turn it off with its existing switch instead of changing it.
- openspec/adr/0145-the-server-desktop-is-one-whole-screen-display-terminay-owns-reachable-only-through-a-private-socket.md - the display outlives a server restart; the helper ends it through the holder's own directory-removal check, leaving the product unchanged.
- openspec/adr/0036-five-minute-ci-budget-with-parallel-gates-and-eighteen-shards.md - the new regression test adds about 50 s to one file in the parallel server test job.
- Every other ADR up to 0188 was screened by title: none governs how tests start or stop server processes.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The rule (standalone-server tests leave nothing running) is a CI and test-suite contract and lives in the `pull-request-ci` spec.

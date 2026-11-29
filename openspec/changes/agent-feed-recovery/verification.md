# Verification: agent-feed-recovery

Reviewed 2026-11-29, against origin/main.

| Dimension | Result |
| --- | --- |
| Completeness | 16/16 tasks checked; 15 delta requirements reviewed. The independent review did not verify the upstream Antigravity work or the 50-run experiment; the author ran both. |
| Correctness | Retry budgets, cancellation, generation fencing, readiness order, harness isolation, unknown projection, waits, triggers and UI settings reviewed and exercised by affected suites. |
| Coherence | Implementation follows the host-owned retry and per-harness instance design. No Electron privilege or project/terminal authorization regression found in reviewed changes. |

## Findings fixed

- Observer loss without foreground/command evidence released a working provider
  into idle and fired `terminal.idle`. Fan-out now suppresses completion for
  `structured:released`. A regression failed before the fix, and verifies that
  a later real command still emits both completion events.
- The public SDK harness retained pending/failed readiness for disabled
  harnesses, unlike the real supervisor. It now filters both stored readiness
  on a switch and subsequent reports. A regression failed before the fix.

## Validation

- Affected workspace builds and typechecks passed.
- Focused server/client tests: 114 passed.
- Built-in agents suite: 109 passed, four skipped.
- Extension API suite from its workspace: 140 passed.
- MCP terminal adapter and inventory/extension UI checks: 37 passed.
- Docker E2E via `npm run test:e2e -- e2e/agent-feed-recovery.spec.ts`:
  one passed. Artifacts: `.docker-cache/e2e/20261129T225544Z-3690353`.
- `npm run lint` completed with warnings/information, no errors.
- `git diff --check` passed.
- `openspec validate --all`: this change passed; 13 other changes failed.
  An extracted `main` baseline has exactly the same failing change IDs.

An initial root-directory invocation of every SDK test failed because release
verifier tests require the package working directory; the package's own test
command passed. This is not an implementation failure.

## Second pass

Every scenario was mapped to code and tests. Three had code but no direct test,
and gained one: an undeclared harness refused through a real extension child, a
provider error while live, and Quarantined preferred to Reconnecting. Fan-out's
`structured:released` rule applies only to lost observation; an agent that exits
still reports through its provider.

Timing-sensitive suites: 50 runs idle and 50 with twice as many busy loops as
CPUs, no failures. Full server-core suite: 3,000 passed. Server suite: 680
passed, with the `TERMINAY_*` variables of the surrounding terminal unset.

Limits: the per-harness extension tests were confirmed to fail on the old source
after the fact. The host, client, MCP and UI tests were written with their code
and were not run against the old code. No unresolved findings.

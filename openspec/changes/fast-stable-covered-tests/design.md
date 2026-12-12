## Context

Evidence comes from the last 80 non-cancelled pull-request CI runs (6–12 December 2026), their per-job timings, and 2,654 downloaded job logs. All online Ubuntu runners sit on one host, so jobs that run at once inflate each other's durations. The budget leaves queueing out: it is the queue-excluded critical path, assuming idle runners.

## Goals / Non-Goals

**Goals:**
- A failed test fails the run, and a passing run needs no retries.
- The queue-excluded critical path from push to all-green stays under 300 s.
- Every requirement in `openspec/specs/` either names its tests or is a listed gap, and the list of gaps only shrinks.

**Non-Goals:**
- Line or branch coverage percentages.
- Adding runner capacity. That is the operator's lever, and queue time is out of the budget.

## Decisions

### Retries off, flakes fixed at the cause
`retries: 0` in every environment. A test that needs a retry has a race. The race is fixed in the test when the test waited on the wrong signal, and in the product when the product is wrong. No timeouts are raised, and no test-level retry loops are added. A helper may wait for the state its next action needs, such as a listbox being open before an option is picked. Waiting for a ready state is not a retry.

*Alternative rejected:* keep retries and report the flaky tests. A retry still lets a real intermittent product bug reach `main`.

### Flake hunt on a schedule
Each night a workflow runs the E2E suite three times on `main` with `--retries=0` (`--repeat-each=3`), sharded like pull-request CI. It fails, listing every test that failed in any repetition. This catches rare flakes that one pull-request run would miss, without putting repetition on the pull-request critical path.

### Critical-path restructuring
Measured chains, queue excluded:

| Chain | Today | Plan |
| --- | --- | --- |
| changes → e2e-image → E2E shard | 500–570 s | Image does `build:app` only (≈90 s build + export/push). Shards sized to ≤120 s of estimated test time. |
| changes → linux-artifacts → systemd restart | 440–690 s | The archive producer stops before electron-builder. The AppImage becomes its own producer for the glibc floor. Systemd restart and Desktop setup become separate jobs. |
| Single jobs at 4–5 min (container smoke, unit gate, workspace tests, bot MCP, WebRTC) | 200–300 s | Split by independent case, or trimmed where a step repeats another job's work. |

The shard-list validation test that runs inside the image build moves to the unit gate. It reads only the source tree. The Vite prebundle moves to a parallel layer, or into shard global setup if that is cheaper.

### Shards sized by budget
The planner already has per-test durations. A contract test plans the suite for the configured shard count and fails when any shard's estimated duration exceeds 120 s. This forces the count up as the suite grows, so it never needs re-tuning by hand.

### Coverage by tag, ratcheted
`// @covers <capability>: <Requirement title>` sits in a test file, at the test that verifies the requirement. Tags live with tests, so they move with them. The checker validates them against spec headings, so a renamed requirement breaks a stale tag loudly. `openspec/coverage-gaps.json` lists the uncovered requirements per capability. The checker fails on:
- an unknown tag;
- an uncovered requirement that is not in the list;
- a listed requirement that is now covered, so the list shrinks as tests are added.

It needs no install and runs in the specification-checks job. The initial mapping is produced by reviewing each capability's requirements against its existing tests. A tag is added only where a test actually asserts the requirement's behaviour.

## Risks / Trade-offs

- [Turning retries off makes CI red before every flake is fixed] → Fix the known clusters first on this branch, and prove stability with repeated runs before merging.
- [More shards cost more runner-minutes in total] → Queue time is out of budget. The per-shard fixed overhead (checkout, pull, container start) is about 20 s, so the cost is bounded.
- [Host contention inflates job times past 300 s on a busy runner host] → The report shows the timing; it does not fail the run. Failing on contention would itself be a flake.
- [Hand-made coverage tags can overstate coverage] → The tag rule says the test must assert the requirement. Review is the guard. The checker cannot judge assertion quality.

## Boundaries

No architectural or security boundary moves. The CI supply-chain boundary is unchanged: no new secret reaches a job that runs pull-request code. The coverage checker reads only repository files.

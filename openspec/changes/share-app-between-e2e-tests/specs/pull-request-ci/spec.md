## ADDED Requirements

### Requirement: End-to-end tests share a running app

Desktop end-to-end tests that need nothing from the app's launch SHALL take a running app from an earlier test in the same worker instead of starting one. Between two tests the app SHALL be put back to what a first launch shows: its projects closed through the command a window sends, one project with one terminal, first-launch settings, empty browser storage and clipboard, the real native dialogs, and one window with a new document. An app that cannot be shown to be back in that state SHALL be closed and the next test SHALL start another. Only the E2E harness SHALL install the reset operation. The production entry point SHALL expose no reset operation, including when launched with test environment variables.

#### Scenario: A test follows one that passed

- **WHEN** a sharing test starts after another has passed in its worker
- **THEN** it runs in the same app process and finds none of the earlier test's projects, terminals, storage, dialogs or windows

#### Scenario: A test follows one that failed

- **WHEN** a sharing test fails
- **THEN** its diagnostics are kept, its app is closed and the next test starts another

#### Scenario: A test leaves saved state that is not put back

- **WHEN** the app's data directory holds saved state that differs from the state it started with
- **THEN** the app is closed, and the log says what had changed

#### Scenario: A test needs its own app

- **WHEN** a desktop test is tagged as needing its own app, or its spec is not listed as sharing
- **THEN** it starts an app that no other test uses, and no shared app runs beside it in that worker

### Requirement: One E2E job runs the whole suite

A pull request or main run SHALL run the complete E2E suite in one job that a free runner takes as soon as the E2E image is ready. The job SHALL run tests in parallel workers, each with its own display, profiles and mutable fixture state. Tests that rebuild shared native modules SHALL run in a container of their own beside the others. Together the containers SHALL run every test exactly once, and the job SHALL fail when either fails.

#### Scenario: A pull request runs the suite

- **WHEN** the E2E image is ready
- **THEN** one job runs every test once, across its workers and the container for native packaging

#### Scenario: Only the packaging test fails

- **WHEN** every other test passes and a test in the native packaging container fails
- **THEN** the job fails and its log holds both containers' output

## MODIFIED Requirements

### Requirement: Balanced E2E shards

The E2E suite SHALL distribute tests across the shard count its workflow configures, using recorded durations where available and deterministic fallback estimates for new tests. Tests sharing setup SHALL remain together. Every selected test SHALL run in exactly one shard. The plan SHALL validate real test identities against the runner's selection semantics. Unrepresentable titles SHALL be diagnosed explicitly rather than silently omitting coverage.

#### Scenario: Duration-balanced assignment

- **WHEN** a shard plan is generated with timing evidence
- **THEN** each independent unit is assigned deterministically to minimize estimated shard duration and every test is covered once

#### Scenario: Shared-instance spec stays together

- **WHEN** a spec shares setup or declares serial execution
- **THEN** its tests stay together in declaration order

#### Scenario: No empty shard

- **WHEN** the suite is planned for the configured shard count
- **THEN** every shard has work and every selected test belongs to exactly one shard

#### Scenario: A heavy test's shard is dealt fewer tests

- **WHEN** a test has no recorded duration and is tagged heavy
- **THEN** its conservative fallback cost exceeds an ordinary unknown test so its shard receives proportionally less other work

#### Scenario: A file of slow tests is spread

- **WHEN** independent slow tests belong to one file
- **THEN** they are distributed by estimated load across shards instead of assigned as a contiguous slice

#### Scenario: A title the list cannot express

- **WHEN** the planner cannot express a test identity
- **THEN** CI reports the invalid identity explicitly and does not report a partial suite as successful

#### Scenario: Isolated parallel workers

- **WHEN** a shard uses multiple workers
- **THEN** each owns its virtual display, test profiles and mutable fixture state, while tests sharing setup stay ordered within one worker

#### Scenario: Native packaging requires exclusive execution

- **WHEN** a shard contains a test that rebuilds shared native modules
- **THEN** it uses one worker and its assigned load accounts for that reduced capacity

### Requirement: Per-test timing in CI logs

Each CI E2E run SHALL record every test's duration in a machine-readable report that it keeps with its artifacts, and SHALL print the slowest tests with their durations in the job log whether the tests pass or fail. Printing the summary SHALL NOT change the run's exit status.

#### Scenario: Slowest tests appear in the log

- **WHEN** an E2E run finishes
- **THEN** its job log lists the slowest tests in that run with their durations, followed by the run's original pass or fail result

### Requirement: A scheduled flake hunt finds intermittent failures

A scheduled workflow SHALL run the complete E2E suite on `main` at least once a day, repeating every test three times with no retries, divided into balanced shards. It SHALL fail when any repetition of any test fails, and SHALL list each such test with the number of repetitions it failed.

#### Scenario: A rare flake

- **WHEN** one of three repetitions of a test fails in the scheduled run
- **THEN** the run fails and lists that test with one failed repetition

#### Scenario: A stable suite

- **WHEN** every repetition of every test passes
- **THEN** the scheduled run succeeds

### Requirement: Docs-only changes skip the heavy jobs

On a docs-only change every build, packaging, image, end-to-end and test job other than the specification checks, the every-change validation and the width-cap check SHALL be skipped by a job condition, so that its commit status reports skipped rather than missing. The pull-request trigger SHALL NOT filter by path. On a change that touches code, every job SHALL run.

#### Scenario: A docs-only pull request

- **WHEN** a pull request is docs-only
- **THEN** the change detector, the specification checks, the every-change validation and the width-cap check report success, and every other check, including E2E and the macOS smoke, reports skipped

#### Scenario: A code pull request

- **WHEN** a pull request changes code
- **THEN** every job runs as for any code change

#### Scenario: The change detector fails

- **WHEN** the change-detection job itself fails
- **THEN** the run fails and no heavy job reports success

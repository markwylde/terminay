## ADDED Requirements

### Requirement: E2E tests pass on the first attempt

The E2E suite SHALL run with no test retries, in CI and locally. A test that fails on its only attempt SHALL fail its shard. A test SHALL NOT retry its own assertions or actions in a loop to absorb a race. It MAY wait for the state its next step requires.

#### Scenario: A test fails once

- **WHEN** an E2E test fails on its first attempt in CI
- **THEN** its shard fails, and no retry runs

#### Scenario: The configuration allows no retries

- **WHEN** the Playwright configuration is loaded with or without `CI` set
- **THEN** its retry count is zero

### Requirement: A scheduled flake hunt finds intermittent failures

A scheduled workflow SHALL run the complete E2E suite on `main` at least once a day, repeating every test three times with no retries, sharded like pull-request CI. It SHALL fail when any repetition of any test fails, and SHALL list each such test with the number of repetitions it failed.

#### Scenario: A rare flake

- **WHEN** one of three repetitions of a test fails in the scheduled run
- **THEN** the run fails and lists that test with one failed repetition

#### Scenario: A stable suite

- **WHEN** every repetition of every test passes
- **THEN** the scheduled run succeeds

### Requirement: Every requirement names its tests or is a listed gap

A test file SHALL declare each main-specification requirement it verifies with a comment of the form `@covers <capability>: <Requirement title>`, naming the requirement as its `### Requirement:` heading reads. A requirement is covered when at least one test file under `e2e/`, `scripts/`, `src/`, `electron/`, `packages/`, `apps/` or `extensions/` declares it. Every requirement that is not covered SHALL be listed under its capability in `openspec/coverage-gaps.json`. A checker run by the specification-checks job SHALL fail, naming each offender, when a declaration names a capability or requirement that does not exist, and when a requirement is neither covered nor listed. The checker SHALL need no dependency install or build.

#### Scenario: A covered requirement

- **WHEN** `e2e/bots.spec.ts` contains `@covers terminay-bots: Bot creation` and `terminay-bots` has that requirement
- **THEN** the checker counts the requirement as covered

#### Scenario: A stale declaration

- **WHEN** a requirement is renamed and a test still declares its old title
- **THEN** the checker fails and names the file and the unknown title

#### Scenario: A new requirement without a test

- **WHEN** a change adds a requirement to a main specification, no test declares it, and the gap list does not list it
- **THEN** the checker fails and names the requirement

### Requirement: The coverage gap list only shrinks

The checker SHALL fail, naming the entry, when `openspec/coverage-gaps.json` lists a requirement that a test declares, or a requirement or capability that does not exist. On a pull request it SHALL also fail when a capability lists more gaps than the base branch's list does. It SHALL print the number of covered and uncovered requirements per capability.

#### Scenario: A gap gets a test

- **WHEN** a test is added that declares a requirement the gap list still lists
- **THEN** the checker fails until the entry is removed

#### Scenario: A new requirement is listed instead of tested

- **WHEN** a pull request adds a requirement and lists it in the gap list rather than adding a test
- **THEN** the checker fails, naming the capability and the requirement

#### Scenario: A removed requirement stays listed

- **WHEN** the gap list names a requirement that no specification has
- **THEN** the checker fails and names the entry

### Requirement: CI reports its critical path

Every pull-request and `main` CI run SHALL end with a report job that runs after every other job, whatever their results. It SHALL compute the run's queue-excluded execution critical path from the jobs' start and completion times and the workflow's job dependencies, print that path, its jobs and their durations, and compare it with 300 seconds. A path of 300 seconds or more SHALL produce a warning, not a failure.

#### Scenario: A run within budget

- **WHEN** every job has finished and the longest dependency chain's summed execution time is 260 seconds
- **THEN** the report prints that chain and says it is within the 300-second budget

#### Scenario: A run over budget

- **WHEN** the longest chain's summed execution time is 340 seconds
- **THEN** the report warns, names the chain and its slowest job, and the run's result is unchanged

## MODIFIED Requirements

### Requirement: Balanced E2E shards

The E2E suite SHALL distribute tests across the shard count CI configures, using recorded durations where available and deterministic fallback estimates for new tests. Tests sharing setup SHALL remain together. Every selected test SHALL run in exactly one shard. The plan SHALL validate real test identities against the runner's selection semantics. Unrepresentable titles SHALL be diagnosed explicitly rather than silently omitting coverage. The configured shard count SHALL be large enough that no shard's estimated duration exceeds 120 seconds; a contract test run in pull-request CI SHALL plan the suite and fail, naming the shard and its estimate, when one does.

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

#### Scenario: The suite outgrows its shards

- **WHEN** added tests raise a shard's estimated duration above 120 seconds
- **THEN** the shard-budget contract test fails and names that shard and its estimate

### Requirement: Reusable revision-matched verification artifacts

CI SHALL reuse build outputs within a run where consumers require identical inputs and platform boundaries. Reuse SHALL preserve revision, architecture and glibc floor checks and all required test scenarios.

#### Scenario: Linux archive consumers

- **WHEN** multiple jobs exercise the same standalone archive
- **THEN** each receives verified bytes produced for that run's revision and supported Linux floor

#### Scenario: Independent Linux verification consumers

- **WHEN** the standalone archive and the AppImage are each built for the run's revision inside the supported floor environment, by separate producer jobs that run in parallel
- **THEN** the systemd restart and Desktop setup checks depend only on the archive producer, the floor verification depends on both producers, and each consumer verifies transferred digests before execution
- **AND** final readiness still requires every one of those checks

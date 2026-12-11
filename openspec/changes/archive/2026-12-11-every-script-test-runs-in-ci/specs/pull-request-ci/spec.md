## ADDED Requirements

### Requirement: Every script test runs in pull-request CI or is quarantined

Every `scripts/**/*.test.mjs` file SHALL be run by a pull-request workflow or listed in `scripts/script-test-quarantine.json`. A file is run when a `run:` command of such a workflow names it or a matching glob, directly or through the npm scripts, Turbo tasks, runner files and Dockerfiles it reaches. A contract test run in pull-request CI SHALL fail and name every script test that is neither.

#### Scenario: A new script test is not wired in

- **WHEN** a pull request adds `scripts/new-guard.test.mjs` and no pull-request workflow command reaches it
- **THEN** the contract test fails and names `scripts/new-guard.test.mjs`

#### Scenario: A test reached through npm scripts

- **WHEN** a workflow runs `npm run smoke`, and `smoke` runs `npm run test:x`, which names `scripts/x.test.mjs`
- **THEN** the contract test counts `scripts/x.test.mjs` as run

#### Scenario: A test reached through a runner file or Dockerfile

- **WHEN** a workflow runs `sh scripts/run-x.sh`, which runs `"$(dirname "$0")/x.mjs"`, which names `scripts/sub/x.test.mjs`; or builds a Dockerfile whose steps name a test
- **THEN** the contract test counts that test as run

#### Scenario: A test reached through a glob

- **WHEN** a script runs `node --test scripts/area-*.test.mjs`
- **THEN** every existing `scripts/area-*.test.mjs` counts as run

#### Scenario: A test only a non-pull-request workflow runs

- **WHEN** a script test is named only by a workflow that triggers on push, tags, a schedule or dispatch
- **THEN** the contract test fails for it unless it is quarantined

### Requirement: Each quarantined script test has a reason

Each entry of `scripts/script-test-quarantine.json` SHALL map an existing script test that no pull-request workflow runs to a non-empty reason. The contract test SHALL fail and name the entry when its reason is empty, when its file does not exist, and when a pull-request workflow runs its file.

#### Scenario: A quarantined test with a reason

- **WHEN** an unreached script test is listed with the reason that it needs a packaged macOS application
- **THEN** the contract test passes for it

#### Scenario: A quarantine entry without a reason

- **WHEN** an entry maps a file to an empty or blank reason
- **THEN** the contract test fails and names that entry

#### Scenario: A quarantine entry for a missing file

- **WHEN** an entry names a file that does not exist
- **THEN** the contract test fails and names that entry

#### Scenario: A quarantined test that a pull-request workflow runs

- **WHEN** a pull-request workflow reaches a quarantined file
- **THEN** the contract test fails and names that entry

### Requirement: Script-test jobs are bounded and fail on any failure

Each CI job that runs script tests SHALL have a time limit of five minutes, SHALL run every test file with a per-test timeout and forced exit, and SHALL fail when any test file fails or stalls.

#### Scenario: A failing script test fails its job

- **WHEN** one file run by a script-test job fails
- **THEN** that job fails

#### Scenario: A stalled script test

- **WHEN** a test in a script-test job never finishes
- **THEN** its per-test timeout fails it, and the job fails within its five-minute limit

## MODIFIED Requirements

### Requirement: Independent verification runs in separate jobs

CI SHALL run work that shares no state in separate jobs or processes rather than in sequence. The unit gate, the script-test jobs and the workspace suites SHALL be separate jobs that between them run exactly the commands of `npm run test:ci`, each once. The container image smoke SHALL run all of its cases, each in its own process and on host ports no other case publishes.

#### Scenario: The unit jobs cover the local command

- **WHEN** the commands run by the unit gate job, the script-test jobs and the workspace suites job are combined
- **THEN** they are the commands of `npm run test:ci`, with none missing and none repeated

#### Scenario: Smoke cases do not collide

- **WHEN** the container image smoke runs
- **THEN** every case, including the control, runs to its own result, and no two cases publish the same host port

## ADDED Requirements

### Requirement: Every active change validates on every change

CI SHALL run an every-change validation job on every run of the CI workflow, whatever the change touched, that validates the main specifications and every active change together (`openspec validate --all`). The job SHALL wait on no other job and SHALL fail when any main specification or any active change fails validation, including a change the pull request does not touch. It SHALL need no dependency install, build or Docker, SHALL have a hard five-minute limit, and its one download, the OpenSpec CLI, SHALL retry transient registry failures.

#### Scenario: A change leaves another change's delta stale

- **WHEN** a pull request gives a main requirement a scenario that an untouched active change's MODIFIED block of that requirement omits
- **THEN** the every-change validation job fails and names that change

#### Scenario: A main specification is invalid

- **WHEN** a pull request leaves a main specification with a requirement that has no scenario
- **THEN** the every-change validation job fails

#### Scenario: A docs-only change

- **WHEN** a pull request changes only `.md` files under `openspec/`
- **THEN** the every-change validation job runs and is not skipped

#### Scenario: Every change is valid

- **WHEN** every main specification and every active change validates
- **THEN** the every-change validation job succeeds

#### Scenario: Validation stalls

- **WHEN** the OpenSpec CLI download or validation stops making progress
- **THEN** the job fails within five minutes rather than waiting on

## MODIFIED Requirements

### Requirement: Docs-only changes skip the heavy jobs

On a docs-only change every build, packaging, image, end-to-end and test job other than the specification checks and the every-change validation SHALL be skipped by a job condition, so that its commit status reports skipped rather than missing. The pull-request trigger SHALL NOT filter by path. On a change that touches code, every job SHALL run.

#### Scenario: A docs-only pull request

- **WHEN** a pull request is docs-only
- **THEN** the change detector, the specification checks and the every-change validation report success, and every other check, including each E2E shard and the macOS smoke, reports skipped

#### Scenario: A code pull request

- **WHEN** a pull request changes code
- **THEN** every job runs as for any code change

#### Scenario: The change detector fails

- **WHEN** the change-detection job itself fails
- **THEN** the run fails and no heavy job reports success

### Requirement: The docs-only gate is guarded by a contract test

A contract test SHALL fail when any job other than the change detector, the specification checks and the every-change validation lacks the dependency on the change detector or the docs-only job condition, when the specification checks or every-change validation job is conditional, when the pull-request trigger filters by path, or when the docs-only rules accept any path outside the allowed Markdown, YAML and image files.

#### Scenario: A new job without the gate

- **WHEN** a job is added to the CI workflow without `needs: changes` and the docs-only condition
- **THEN** the contract test fails and names the job

#### Scenario: An always-run job made conditional

- **WHEN** the specification checks or the every-change validation job gains a job condition
- **THEN** the contract test fails

#### Scenario: The allow-list grows

- **WHEN** the docs-only rules are changed to accept a source, script, workflow, evidence script or nested Markdown path
- **THEN** the contract test fails

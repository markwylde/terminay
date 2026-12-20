## ADDED Requirements

### Requirement: A width cap fails CI
CI SHALL run a width-cap job on every run of the CI workflow, whatever the change touched. It SHALL fail when any source or test of the app, the design system, the kitchen sink or the hosts' pages caps a width, naming each file, line and cap, with no list of allowed files or counts. The job SHALL wait on no other job, SHALL need no dependency install, build or Docker, and SHALL have a hard five-minute limit.

#### Scenario: A change adds a cap
- **WHEN** a pull request adds `max-width: 640px` to a stylesheet
- **THEN** the width-cap job fails and names the stylesheet and the line

#### Scenario: A clean change
- **WHEN** no source caps a width
- **THEN** the width-cap job passes

#### Scenario: A docs-only change
- **WHEN** a pull request touches only documentation
- **THEN** the width-cap job still runs

## MODIFIED Requirements

### Requirement: Docs-only changes skip the heavy jobs

On a docs-only change every build, packaging, image, end-to-end and test job other than the specification checks, the every-change validation and the width-cap check SHALL be skipped by a job condition, so that its commit status reports skipped rather than missing. The pull-request trigger SHALL NOT filter by path. On a change that touches code, every job SHALL run.

#### Scenario: A docs-only pull request

- **WHEN** a pull request is docs-only
- **THEN** the change detector, the specification checks, the every-change validation and the width-cap check report success, and every other check, including each E2E shard and the macOS smoke, reports skipped

#### Scenario: A code pull request

- **WHEN** a pull request changes code
- **THEN** every job runs as for any code change

#### Scenario: The change detector fails

- **WHEN** the change-detection job itself fails
- **THEN** the run fails and no heavy job reports success

### Requirement: The docs-only gate is guarded by a contract test

A contract test SHALL fail when any job other than the change detector, the specification checks, the every-change validation and the width-cap check lacks the dependency on the change detector or the docs-only job condition, when one of those always-run jobs is conditional, when the pull-request trigger filters by path, or when the docs-only rules accept any path outside the allowed Markdown, YAML and image files.

#### Scenario: A new job without the gate

- **WHEN** a job is added to the CI workflow without `needs: changes` and the docs-only condition
- **THEN** the contract test fails and names the job

#### Scenario: An always-run job made conditional

- **WHEN** the specification checks, the every-change validation or the width-cap job gains a job condition
- **THEN** the contract test fails

#### Scenario: The allow-list grows

- **WHEN** the docs-only rules are changed to accept a source, script, workflow, evidence script or nested Markdown path
- **THEN** the contract test fails

## ADDED Requirements

### Requirement: CI decides whether a change touches code

CI SHALL first decide whether a change touches code, comparing a pull request's head with its merge base and a push with the commit before it. A change SHALL be docs-only when every changed path is a root Markdown file, or a `.md`, `.yaml`, `.png` or `.svg` file under `openspec/` or `docs/` outside `docs/operations/`. Any other path SHALL count as code. A change whose paths cannot be computed, or that has none, SHALL count as code.

#### Scenario: Specification files only

- **WHEN** a pull request changes only `.md` files under `openspec/`
- **THEN** the change is docs-only

#### Scenario: Docs and code together

- **WHEN** a pull request changes a file under `docs/` and a file under `src/`
- **THEN** the change counts as code

#### Scenario: Markdown inside a package

- **WHEN** a pull request changes only a `README.md` inside an extension or package
- **THEN** the change counts as code

#### Scenario: A runbook that tests read

- **WHEN** a pull request changes only a file under `docs/operations/`
- **THEN** the change counts as code

#### Scenario: Code kept as evidence under openspec

- **WHEN** a pull request changes only a script under `openspec/adr/evidence/`
- **THEN** the change counts as code

#### Scenario: The base cannot be compared

- **WHEN** the base commit is missing, unreachable, all zeros, or not an ancestor of a pushed head
- **THEN** CI treats the change as code

### Requirement: A docs-only push to main follows a verified commit

A push to `main` SHALL count as docs-only only when the newest earlier commit that carries CI statuses has a successful combined status, and every change since that commit is docs-only. A docs-only push therefore never leaves an earlier code push unverified, even when it cancels that push's run. Otherwise CI SHALL treat the push as code.

#### Scenario: A docs-only push follows a code push that was not verified

- **WHEN** a docs-only push to `main` arrives while the previous commit's run is pending, cancelled or failed
- **THEN** CI treats the push as code and runs every job

#### Scenario: A docs-only push after a green commit

- **WHEN** a push to `main` changes only docs-only paths and the commit before it is green
- **THEN** the push is docs-only

#### Scenario: Commits that CI never ran for

- **WHEN** the commits between a docs-only push and the last green commit carry no statuses and are docs-only, such as the spec-progress widget commit
- **THEN** the push is docs-only

### Requirement: Docs-only changes skip the heavy jobs

On a docs-only change every build, packaging, image, end-to-end and test job other than the specification checks SHALL be skipped by a job condition, so that its commit status reports skipped rather than missing. The pull-request trigger SHALL NOT filter by path. On a change that touches code, every job SHALL run.

#### Scenario: A docs-only pull request

- **WHEN** a pull request is docs-only
- **THEN** the change detector and the specification checks report success, and every other check, including each E2E shard and the macOS smoke, reports skipped

#### Scenario: A code pull request

- **WHEN** a pull request changes code
- **THEN** every job runs as for any code change

#### Scenario: The change detector fails

- **WHEN** the change-detection job itself fails
- **THEN** the run fails and no heavy job reports success

### Requirement: Specification checks run on every change

CI SHALL run one specification-checks job on every pull request and push, whatever the change touched. It SHALL validate the main specifications and every active change that the change adds, and run the repository tests that read `openspec/`, `docs/` or root Markdown without a build. It SHALL need no dependency install, build or Docker, so that a docs-only change finishes in a few minutes. Its one download, the OpenSpec CLI, SHALL retry transient registry failures.

#### Scenario: A docs-only change breaks a main spec

- **WHEN** a docs-only pull request leaves a main specification invalid
- **THEN** the specification-checks job fails

#### Scenario: A docs-only change adds an invalid change

- **WHEN** a docs-only pull request adds an active change whose deltas do not validate
- **THEN** the specification-checks job fails

#### Scenario: A code change

- **WHEN** a pull request changes code
- **THEN** the specification-checks job runs beside the heavy jobs

### Requirement: The docs-only gate is guarded by a contract test

A contract test SHALL fail when any job other than the change detector and the specification checks lacks the dependency on the change detector or the docs-only job condition, when the specification checks job is conditional, when the pull-request trigger filters by path, or when the docs-only rules accept any path outside the allowed Markdown, YAML and image files.

#### Scenario: A new job without the gate

- **WHEN** a job is added to the CI workflow without `needs: changes` and the docs-only condition
- **THEN** the contract test fails and names the job

#### Scenario: The allow-list grows

- **WHEN** the docs-only rules are changed to accept a source, script, workflow, evidence script or nested Markdown path
- **THEN** the contract test fails

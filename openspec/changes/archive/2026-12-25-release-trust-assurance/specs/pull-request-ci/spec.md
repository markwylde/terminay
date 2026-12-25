## MODIFIED Requirements

### Requirement: CI decides whether a change touches code

CI SHALL first decide whether a change touches code, comparing a pull request's head with its merge base and a push with the commit before it. A change SHALL be docs-only when every changed path is a root Markdown file, or a `.md`, `.yaml`, `.png` or `.svg` file under `openspec/` or `docs/` outside `docs/operations/` and `docs/security/`. Any other path SHALL count as code. A change whose paths cannot be computed, or that has none, SHALL count as code.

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

#### Scenario: A security document that tests read

- **WHEN** a pull request changes only a file under `docs/security/`
- **THEN** the change counts as code

#### Scenario: Code kept as evidence under openspec

- **WHEN** a pull request changes only a script under `openspec/adr/evidence/`
- **THEN** the change counts as code

#### Scenario: The base cannot be compared

- **WHEN** the base commit is missing, unreachable, all zeros, or not an ancestor of a pushed head
- **THEN** CI treats the change as code

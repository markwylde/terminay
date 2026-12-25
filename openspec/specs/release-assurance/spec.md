# release-assurance Specification

## Purpose
Define the repository configuration invariants a release relies on, and the security documentation that describes them.

## Requirements

### Requirement: Canonical-forge release write access is confined and bounded

The canonical-forge release workflow SHALL run with a read-only token by
default, SHALL grant write access only to the jobs that create, fill or publish
the release, SHALL bound every job's runtime, SHALL fail a shell step on any
command, unset variable or pipeline error, and SHALL NOT cancel a release that
is in progress.

#### Scenario: A job gains write access or loses its bound

- **WHEN** the workflow grants write access to another job or scope, or a job has no timeout
- **THEN** the release configuration check fails

#### Scenario: A running release could be cancelled

- **WHEN** the workflow allows a release in progress to be cancelled
- **THEN** the release configuration check fails

### Requirement: macOS hardening matches the reviewed set

macOS packaging SHALL enable the hardened runtime and SHALL request exactly the
reviewed entitlements for the application and for its helper processes.

#### Scenario: An entitlement is added

- **WHEN** an entitlement outside the reviewed set is added, or the hardened runtime is turned off
- **THEN** the release configuration check fails

### Requirement: Desktop updates come from the project's own releases

The update feed the Desktop reads and the feed packaging declares SHALL both name
the project's `markwylde/terminay` GitHub repository, and every built-in update
address SHALL use HTTPS.

#### Scenario: A feed names another repository

- **WHEN** the packaged update feed or the updater names another repository
- **THEN** the release configuration check fails

#### Scenario: An unencrypted address

- **WHEN** a built-in update address uses HTTP
- **THEN** the release configuration check fails

### Requirement: The release signing key reaches only signing steps

The private release signing key SHALL be given only to the workflow steps that
sign a server archive, and to the callers that pass it to that signing workflow.

#### Scenario: Another step reads the key

- **WHEN** a workflow step that does not sign an archive names the private key
- **THEN** the release configuration check fails

### Requirement: Security documentation names files that exist

Every repository path the security documentation cites SHALL exist.

#### Scenario: A cited file moves

- **WHEN** a path cited in the security documentation no longer exists
- **THEN** the release configuration check fails

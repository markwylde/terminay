## MODIFIED Requirements

### Requirement: Side-by-side updates

An update SHALL install side-by-side into a new exact slot. It MUST NOT mutate
the active `node_modules` or run `npm update`. Permission expansion SHALL require
fresh confirmation. When active sessions use the provider, activation SHALL wait
for an explicit drain or restart rather than hot-swapping code beneath live PTY
or filesystem state. A successful update that selects a slot for a disabled
extension SHALL preserve disablement, report the runtime as stopped, and
publish the committed registry revision.

#### Scenario: Update while sessions are live

- **WHEN** an update is installed while active sessions use the provider
- **THEN** activation waits for an explicit drain or restart

#### Scenario: Update expands permissions

- **WHEN** an update declares additional permissions
- **THEN** fresh authorized confirmation is required

#### Scenario: Update a disabled extension

- **WHEN** a successful update selects a new slot for a disabled extension
- **THEN** the extension remains disabled and the command reports the new
  version as stopped without a prior runtime failure and publishes the committed revision

### Requirement: Rollback slots

The server SHALL retain at least one known-good exact slot. Rollback SHALL probe
and select it atomically and MUST NOT reverse external actions. A successful
rollback of a disabled extension SHALL preserve disablement, report the
runtime as stopped, and publish the committed registry revision.

#### Scenario: Rollback after a bad update

- **WHEN** the user rolls back an extension
- **THEN** a retained known-good exact slot is probed and selected atomically,
  and no external action is reversed

#### Scenario: Roll back a disabled extension

- **WHEN** a disabled extension is successfully rolled back
- **THEN** the command reports the retained version as stopped and the
  extension remains disabled, with any prior runtime failure cleared and the committed revision published

### Requirement: Disable, uninstall, and retention

Disable SHALL preserve profiles, data, and secret references. Uninstall SHALL be
blocked while the extension is enabled, referenced by profiles or projects,
required by another extension, or in use. Code removal MUST NOT cascade-delete
projects, external resources, credentials, or provider data. An installed
official version MAY be disabled and retained as a rollback floor under the same
slot-retention policy as a custom extension. A release-bundled slot SHALL be an
immutable rollback floor: it MAY be disabled or superseded by a compatible
external slot but MUST NOT be physically removed from that release. On
uninstall the server SHALL commit removal, then stop the host before returning
the updated extension list and publishing the committed revision.

#### Scenario: Uninstall blocked

- **WHEN** the user uninstalls an extension that is enabled, referenced, required
  by another extension, or in use
- **THEN** the uninstall is blocked and its dependants are listed

#### Scenario: Disabled provider projects

- **WHEN** a provider is disabled or incompatible
- **THEN** the projects that used it remain represented and the extension is
  shown explicitly as disabled or incompatible

#### Scenario: Release-bundled slot removal

- **WHEN** removal of a release-bundled slot is attempted
- **THEN** it is refused; the slot may only be disabled or superseded

#### Scenario: Successful uninstall

- **WHEN** the user successfully uninstalls a disabled extension
- **THEN** the server commits removal, ensures the host is stopped, and returns
  the updated extension list and publishes the committed revision

#### Scenario: Host shutdown fails after uninstall commits

- **WHEN** uninstall commits and host shutdown fails
- **THEN** the command reports the shutdown error and the registry retains the removal

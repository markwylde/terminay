## MODIFIED Requirements

### Requirement: Bundled slot as a rollback floor

The immutable artifact shipped with the current release SHALL NOT be physically removable through extension management. A user SHALL be able to disable it, install and select a compatible newer npm version, roll back to the release artifact, or remove the external override. Removing an override SHALL select the bundled slot and preserve the user's enabled or disabled choice. The server SHALL publish the committed registry revision and report a disabled extension as stopped. For an enabled extension, the server SHALL activate the bundled slot and record any activation failure while keeping the bundled slot selected.

#### Scenario: Attempting to remove a built-in

- **WHEN** a user attempts to remove the bundled artifact through extension management
- **THEN** the removal is refused and disable, override, and rollback remain available

#### Scenario: Remove an override while the extension is disabled

- **WHEN** the user removes the npm override of a disabled built-in extension
- **THEN** the command reports the bundled version as stopped and the
  extension remains disabled, with any prior runtime failure cleared and the committed revision published

#### Scenario: Removing an npm override

- **WHEN** the user removes the npm override of an enabled built-in extension
- **THEN** the server activates the bundled slot and reports it as running
  when activation succeeds

#### Scenario: Bundled slot fails to activate after override removal

- **WHEN** removal of an enabled npm override selects the bundled slot and live activation fails
- **THEN** the extension stays enabled with the bundled slot selected and the command reports the activation failure

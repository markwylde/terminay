## ADDED Requirements

### Requirement: Rollback after the unit is stopped

Once `daemon upgrade` has stopped the unit, a failure before the upgraded unit is started, such as switching `current`, rewriting the unit, or reloading the service manager, SHALL roll back as a readiness failure does: the CLI SHALL put back the unit as it stood before the switch, switch `current` back to the previous version, start it, record the run as rolled back with a reason naming the failed step and carrying no raw error text, and exit non-zero.

#### Scenario: Service manager reload fails after the stop

- **WHEN** the service manager refuses to reload the unit rewritten for the new release
- **THEN** the unit as it stood before the switch is back, `current` points at the previous version, that version is started, the run is recorded as rolled back naming the reload, and the command exits non-zero

#### Scenario: Switching current fails after the stop

- **WHEN** `current` cannot be switched to the new release and still names the previous version
- **THEN** the previous version is started, the run is recorded as rolled back naming the switch, and the command exits non-zero

### Requirement: Rollback never starts the previous version under the new unit

A rollback SHALL NOT start the previous version while the service manager may still hold the unit written for the new release. When the unit cannot be put back, the CLI SHALL leave the service stopped, record the run as failed, and exit non-zero.

#### Scenario: The previous unit cannot be put back

- **WHEN** a failure after the stop requires the unit to be restored and writing it back fails
- **THEN** the service is not started, the run is recorded as failed, and the command exits non-zero

## ADDED Requirements

### Requirement: Standalone settings, macros and paired devices survive power loss

A standalone server SHALL flush each save of its settings, macros and paired devices to stable storage before replacing the file. Settings and macros SHALL be canonical state that keeps its last good copy as `<file>.previous` and recovers from it. The paired-device list SHALL be a revocation store that keeps no older copy and fails closed. Empty, zero-filled, unparseable and invalid content SHALL count as corrupt, and the operator SHALL be told of each recovery.

#### Scenario: A save keeps the last good copy

- **WHEN** the standalone server saves its settings or macros over an existing good file
- **THEN** the earlier content is kept as `<file>.previous` and no temporary file is left behind

#### Scenario: A paired-device save keeps no older list

- **WHEN** the standalone server saves its paired-device list over an existing one
- **THEN** no `remote-devices.v1.json.previous` exists and no temporary file is left behind

#### Scenario: Settings come back empty after power loss

- **WHEN** the server starts and `settings.v1.json` is empty or zero-filled and `settings.v1.json.previous` is good
- **THEN** the empty file is kept as `settings.v1.json.corrupt-<timestamp>`, the previous copy is put back in place, the server starts with those settings, and its stderr says the `server-settings` state was restored

#### Scenario: Macros come back corrupt

- **WHEN** the server loads its macros and `macros.v1.json` is corrupt and `macros.v1.json.previous` is good
- **THEN** the corrupt file is kept aside and the macros of the previous copy are loaded

#### Scenario: Invalid content is corrupt

- **WHEN** `settings.v1.json` holds well-formed JSON that is not an object, or `macros.v1.json` holds JSON that is neither an object nor a list or that the macro repository would refuse
- **THEN** it is treated as corrupt, exactly as an empty file is

#### Scenario: No good earlier copy

- **WHEN** the server starts and `settings.v1.json` or `macros.v1.json` is corrupt and its `.previous` is missing or corrupt too
- **THEN** the server exits with status 1, its message names the store (`server-settings` or `macros`) and not the path, it prints no stack trace, and neither file is changed

#### Scenario: Paired devices come back corrupt

- **WHEN** the server starts and `remote-devices.v1.json` is empty or zero-filled
- **THEN** the file is kept as `remote-devices.v1.json.corrupt-<timestamp>`, the server starts with no paired devices, no older list is loaded, push to the devices it no longer trusts stops, and stderr says the paired devices were reset, whichever command read the list

#### Scenario: A device list the registry would refuse

- **WHEN** `remote-devices.v1.json` is a list whose records the device registry rejects, such as an entry with no device id
- **THEN** it is kept aside and reads as no paired devices, and startup does not fail

#### Scenario: A failed read is not corruption

- **WHEN** reading `remote-devices.v1.json` fails for a reason other than its absence
- **THEN** the load fails and the file is neither moved aside nor replaced

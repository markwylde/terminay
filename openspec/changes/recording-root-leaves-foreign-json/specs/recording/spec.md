## ADDED Requirements

### Requirement: Recording roots touch only recording files

The server SHALL treat a `.json` file under a recording root as recording metadata, list it, or rewrite it only when it is a recording's metadata sidecar: a regular-file cast with the same base name sits beside it, or the file is a complete metadata sidecar carrying the metadata version, an opaque recording id, and a relative cast path ending in `.cast` that stays inside the root. Every other file under a recording root SHALL be left unchanged and SHALL NOT be listed as a recording.

#### Scenario: Unrelated JSON file under a recording root
- **WHEN** a recording root contains a `.json` file, even one with `recordingState` set to `recording`, that has no cast with the same base name beside it and is not a complete metadata sidecar
- **THEN** starting the recording service and listing recordings leave that file byte-for-byte unchanged and do not list it as a recording

#### Scenario: A directory named like a cast
- **WHEN** a `.json` file's same-named `.cast` sibling is a directory rather than a file
- **THEN** the `.json` file is not treated as a recording sidecar

#### Scenario: Sidecar beside its cast
- **WHEN** a recording root contains a `.json` sidecar with a cast of the same base name beside it
- **THEN** the recording is listed with that sidecar's metadata

#### Scenario: Complete sidecar whose cast is missing
- **WHEN** a recording root contains a complete metadata sidecar whose cast is absent
- **THEN** the recording is listed as unavailable, and a sidecar left in the `recording` state is reported as `interrupted`

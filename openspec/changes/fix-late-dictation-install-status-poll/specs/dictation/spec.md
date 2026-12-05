## MODIFIED Requirements

### Requirement: Parakeet installation and setup progress

The Parakeet runtime package and model weights SHALL be downloaded only on explicit user request or first setup. Settings SHALL disclose download size, status, and the network requirement, and transcription SHALL work offline after installation. While setup is running, Settings SHALL poll the privileged runtime and show its current phase — prerequisite checks, Python environment creation, engine installation, or model download and load. The phase indicator SHALL remain visibly active when an exact aggregate byte percentage is unavailable, and setup diagnostics SHALL be consumed without exposing local paths or unbounded output. The install's own answer SHALL be the status Settings keeps; polling SHALL end with setup or when Settings closes or leaves the server.

#### Scenario: Explicit installation

- **WHEN** the user requests Parakeet setup
- **THEN** Settings discloses the download size, status, and network requirement before downloading the runtime package and model weights

#### Scenario: Setup phase reporting

- **WHEN** setup is running
- **THEN** Settings shows the current phase and keeps the phase indicator visibly active even when an exact aggregate byte percentage is unavailable
- **AND** diagnostics are consumed without exposing local paths or unbounded output

#### Scenario: Offline transcription after installation

- **WHEN** Parakeet is installed and the server has no network access
- **THEN** transcription still works

#### Scenario: A late poll after a successful install

- **WHEN** a status poll sent during setup answers after the install request has answered ready
- **THEN** Settings keeps showing the engine as installed and no setup progress

#### Scenario: A late poll after a failed install

- **WHEN** a status poll sent during setup answers after the install request has answered with an error
- **THEN** Settings keeps showing that error and no setup progress

#### Scenario: Closing Settings during setup

- **WHEN** Settings closes while setup is still running
- **THEN** Settings sends no further runtime-status polls

#### Scenario: Moving to another server during setup

- **WHEN** Settings moves to another server while setup is still running on the first
- **THEN** Settings sends the first server no further runtime-status polls
- **AND** neither those polls nor the install's answer change what Settings shows for the other server
- **AND** returning to the first server while it still reports setup running does not offer a second install

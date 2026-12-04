## ADDED Requirements

### Requirement: Parakeet setup ends on the install's answer

While setup runs, each runtime-status poll answer SHALL update the setup progress Settings shows. Once the install request answers, its status — ready or error — SHALL be the status Settings shows for that setup, and a poll that answers after it SHALL NOT replace it. Settings SHALL stop polling when setup ends, when Settings closes, or when Settings moves to another server, and an answer from the server Settings has left SHALL NOT replace the status shown for the current one.

#### Scenario: Progress during setup

- **WHEN** a status poll answers while the install request is still running
- **THEN** Settings shows the progress that poll reports

#### Scenario: A late poll after a successful install

- **WHEN** a status poll sent during setup answers after the install request has answered ready
- **THEN** Settings keeps showing the engine as installed
- **AND** does not return to showing setup progress

#### Scenario: A late poll after a failed install

- **WHEN** a status poll sent during setup answers after the install request has answered with an error
- **THEN** Settings keeps showing that error and no setup progress

#### Scenario: Closing Settings during setup

- **WHEN** Settings closes while setup is still running
- **THEN** Settings sends no further runtime-status polls

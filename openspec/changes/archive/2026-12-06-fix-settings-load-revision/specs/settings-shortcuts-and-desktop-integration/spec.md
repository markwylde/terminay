## ADDED Requirements

### Requirement: A settings state older than the newest seen is ignored

The shared terminal-settings client SHALL order server settings state by its
revision. A state older than the newest revision already observed SHALL be
ignored, so a read, update, or reset that resolves after a newer change SHALL
NOT replace it. A state with no revision SHALL be applied unchanged without
lowering the newest revision seen, and a read that fails after a newer change
SHALL leave that change in place without a load error.

#### Scenario: Initial read resolves after a newer change

- **WHEN** the selected server publishes a settings change at a newer revision
  while the client's initial settings read is still in flight
- **THEN** the client keeps the newer change and ignores the read's older
  revision

#### Scenario: A write or reset resolves after a newer change

- **WHEN** a settings write or reset resolves at a revision older than a change
  event the client has already applied
- **THEN** the client keeps the newer change and ignores the write's result

#### Scenario: A state with no revision

- **WHEN** a settings state arrives with no revision
- **THEN** it is applied unchanged and does not lower the newest revision seen

#### Scenario: The read fails after a newer change

- **WHEN** the client's settings read fails after a newer change has been
  applied
- **THEN** the newer change stays and no load error is shown over it

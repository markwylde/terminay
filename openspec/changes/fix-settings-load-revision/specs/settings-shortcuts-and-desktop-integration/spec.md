## ADDED Requirements

### Requirement: A settings read never rolls back a newer change

The shared terminal-settings client SHALL order server settings state by the
revision the server attaches to it. A state whose revision is older than the
newest revision already observed SHALL be ignored, so a read that resolves after
a newer change event SHALL NOT replace that change. A state that carries no
revision SHALL be applied unchanged.

#### Scenario: Initial read resolves after a newer change

- **WHEN** the selected server publishes a settings change at a newer revision
  while the client's initial settings read is still in flight
- **THEN** the client keeps the newer change and ignores the read's older
  revision

#### Scenario: A server that reports no revision

- **WHEN** a settings state arrives with no revision
- **THEN** it is applied unchanged

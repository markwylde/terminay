## ADDED Requirements

### Requirement: The selected server's macro library keeps the newest revision

Wherever the client shows the selected server's macro library — the Command
Bar's list and any other reader — it SHALL treat it as revisioned server state.
A change event that arrives before the initial read resolves SHALL win over the
read's older revision, and an older library SHALL be ignored. A different server
SHALL start a fresh series, and a failed read after a newer change SHALL leave
it in place without an error.

#### Scenario: Change arrives before the initial read resolves

- **WHEN** the selected server publishes a macro change at a newer revision
  while a client's initial library read is still in flight
- **THEN** the client keeps the newer change and ignores the read's older
  revision

#### Scenario: A different server starts a fresh revision series

- **WHEN** the shown server changes while the client is mounted
- **THEN** the client applies the new server's library even at a revision lower
  than the previous server's newest

#### Scenario: The read fails after a newer change

- **WHEN** a client's library read fails after a newer change has been applied
- **THEN** the newer change stays and no load error is shown over it

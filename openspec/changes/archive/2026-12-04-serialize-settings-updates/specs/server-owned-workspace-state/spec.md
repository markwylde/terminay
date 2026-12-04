## ADDED Requirements

### Requirement: Server setting updates are applied in turn

The server SHALL apply server setting updates one at a time, in the order the
server accepts them. Each update SHALL start from the state the update before it
committed and SHALL commit its own revision, so no accepted update is lost. An
update that names an expected revision SHALL be checked against the committed
revision when it is applied. An update that fails SHALL NOT prevent the updates
after it from being applied.

#### Scenario: Two updates arrive together

- **WHEN** two server setting updates arrive while the first is still being
  committed
- **THEN** both changes are kept, the first commits revision N+1 and the second
  commits revision N+2

#### Scenario: Two clients race on the same revision

- **WHEN** two clients each send a server setting update that expects revision N
  at the same time
- **THEN** one update commits revision N+1 and the other receives a revision
  conflict naming revision N+1

#### Scenario: An update fails to commit

- **WHEN** a server setting update fails to commit while another update is
  waiting behind it
- **THEN** the waiting update is applied from the last committed state and
  commits the next revision

### Requirement: A retried server setting update is applied once

A server setting update retried with the same command id SHALL be applied once
and SHALL return the original outcome, including when the retry arrives while
the original is still waiting to be applied.

#### Scenario: A command is retried while the original is waiting

- **WHEN** a server setting update is sent twice with the same command id before
  the first has been applied
- **THEN** the update is committed once and both requests receive the same
  revision

### Requirement: Server settings are loaded once

The server SHALL read and migrate stored server settings once, however many
requests need them first. It SHALL keep migrated settings only after the
migrated state has been committed.

#### Scenario: Settings are first needed by several requests at once

- **WHEN** several requests need server settings before they have been loaded,
  and the stored settings need migrating
- **THEN** the settings are read, backed up and migrated once, and every request
  sees the same revision

#### Scenario: A migration commit fails

- **WHEN** committing migrated server settings fails
- **THEN** the request that loaded them fails, and the next request reads and
  migrates the stored settings again

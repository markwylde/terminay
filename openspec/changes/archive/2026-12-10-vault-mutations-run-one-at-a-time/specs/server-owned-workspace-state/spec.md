## ADDED Requirements

### Requirement: Headless vault mutations apply in order

The headless adapter SHALL apply its mutations (unlock, put, replace, remove,
rewrap and rotate) one at a time, in the order they were requested, each
starting from the envelope, keys and entries left by the one before it. A
mutation that fails SHALL NOT prevent the mutations requested after it. The data
key held in memory SHALL always decrypt the envelope held in memory.

#### Scenario: Two secrets saved at the same time

- **WHEN** two services save different secrets while the first save's write is
  still in progress
- **THEN** both saves succeed, and both secrets are listed and readable, before
  and after the vault is reopened

#### Scenario: Save and replace of the same secret

- **WHEN** a secret is saved and then replaced before the save's write completes
- **THEN** the replace is applied after the save, and the secret reads as the
  replaced value

#### Scenario: Secret saved during a key rotation

- **WHEN** a secret is saved while a key rotation's write is still in progress
- **THEN** the save is applied after the rotation, and every secret, including
  the new one, stays readable without a restart

#### Scenario: Secret saved during a rewrap

- **WHEN** a secret is saved while a rewrap to a new unlock secret is in progress
- **THEN** after reopening, the new unlock secret opens the vault and every
  secret, including the new one, is readable

#### Scenario: Failed write does not block later saves

- **WHEN** one save's write fails while another save is waiting behind it
- **THEN** the first save reports the failure, and the second save succeeds and
  persists

### Requirement: Headless vault lock wins over a mutation in progress

Locking the headless vault SHALL take effect at once. A mutation SHALL NOT
unlock a vault that was locked while it ran, and SHALL NOT persist an envelope
built from a key that the lock discarded. An unlock or rewrap interrupted by a
lock SHALL fail as locked.

#### Scenario: Lock during a key rotation

- **WHEN** the vault is locked while a key rotation's write is still in progress
- **THEN** the vault stays locked after the rotation completes, and unlocking
  it with its unlock secret reads every secret

#### Scenario: Lock during a rewrap

- **WHEN** the vault is locked while a rewrap is deriving its new key
- **THEN** the rewrap fails as locked, nothing new is persisted, and the
  previous unlock secret still opens the vault and reads every secret

#### Scenario: Lock during an unlock

- **WHEN** the vault is locked while an unlock is in progress
- **THEN** the unlock fails as locked and the vault stays locked

#### Scenario: Lock with saves waiting

- **WHEN** the vault is locked while a save waits behind another mutation
- **THEN** the waiting save fails as locked and is not persisted

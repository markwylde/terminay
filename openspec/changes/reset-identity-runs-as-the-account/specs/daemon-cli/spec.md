## ADDED Requirements

### Requirement: Identity reset runs as the run-as account

`daemon reset-identity` SHALL run the server's identity rotation as the installation's run-as account, so every file it writes in the data root belongs to that account and its group. When the CLI runs as root and that account is not root, the CLI SHALL resolve the account before it stops the unit, and SHALL fail without stopping the unit when the account cannot be resolved.

#### Scenario: Reset of a system install run as root

- **WHEN** `sudo terminay daemon reset-identity --yes` runs on a system install whose run-as account is `terminay`
- **THEN** the device record and the host key in the data root belong to user and group `terminay`, and the service becomes ready and stays running without restarting

#### Scenario: Reset run as the run-as account

- **WHEN** `daemon reset-identity --yes` runs as the run-as account itself, or on an install whose run-as account is root
- **THEN** the rotation runs as the user the command runs as, with no change of user

#### Scenario: Run-as account cannot be resolved

- **WHEN** `daemon reset-identity --yes` runs as root and the install record's run-as account cannot be looked up
- **THEN** the command fails and the unit is not stopped

### Requirement: Identity reset repairs root-owned server state

With the unit stopped and before the rotation, `daemon reset-identity` run as root SHALL give each server state file in the data root that root owns back to the run-as account and its group, without following links and without changing any other file. When that repair fails, the CLI SHALL start the unit again and report the failure. When the rotation itself fails, the CLI SHALL leave the unit stopped and say so, so no revoked device reconnects.

#### Scenario: Data root an earlier reset left root-owned

- **WHEN** the device record and host key in a system install's data root are owned by root with mode 0600, and `sudo terminay daemon reset-identity --yes` runs
- **THEN** the identity is rotated, the files belong to the run-as account, and the service becomes ready

#### Scenario: Planted link in the data root

- **WHEN** the run-as account has replaced a state file in the data root with a link to a file elsewhere, and `sudo terminay daemon reset-identity --yes` runs
- **THEN** the linked file's ownership is unchanged, the command fails naming the file, and the unit is started again

#### Scenario: Rotation fails

- **WHEN** `sudo terminay daemon reset-identity --yes` runs and the server's rotation exits with an error
- **THEN** the command fails saying the service is left stopped, and the unit is not started

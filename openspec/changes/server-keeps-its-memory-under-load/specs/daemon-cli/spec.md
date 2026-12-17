## ADDED Requirements

### Requirement: System install grants the server memory and disk priority

At system scope, `daemon install`, `daemon upgrade` run as root, and the host setup a release runs before it first starts SHALL write two root-owned systemd drop-ins, and SHALL reload systemd before the service next starts when either changed:

- `terminay-server.service.d/00-terminay.conf`: `MemoryLow=`, `IOWeight=1000`, and `Delegate=io`
- `system.slice.d/00-terminay.conf`: `MemoryLow=`

Each `MemoryLow=` SHALL be 15% of the host's memory in whole bytes, and at most 1.5 GiB.

#### Scenario: Fresh system install on a 24 GiB host

- **WHEN** `daemon install` runs at system scope on a host with 24 GiB
- **THEN** both drop-ins carry `MemoryLow=1610612736`, the service's also carries `IOWeight=1000` and `Delegate=io`, and systemd is reloaded before the service starts

#### Scenario: A small host

- **WHEN** the host has 2 GiB
- **THEN** both drop-ins carry `MemoryLow=322122547`

#### Scenario: Upgrade performed by an older CLI

- **WHEN** an upgrade switches to a release and runs that release's host setup
- **THEN** both drop-ins are in place and systemd is reloaded before the service starts

#### Scenario: Nothing changed

- **WHEN** `daemon upgrade` runs and both drop-ins are already right
- **THEN** neither file is rewritten and systemd is not reloaded for them

#### Scenario: No privilege, no system install, or user scope

- **WHEN** `daemon upgrade` runs without root, host setup runs on a machine with no Terminay service unit, or `daemon install` runs at user scope
- **THEN** no drop-in is written

### Requirement: Resource grants yield to the operator and never block a command

The drop-ins SHALL leave out `MemoryLow=` or `IOWeight=` where the service unit, or the operator's own `system.slice` file, sets it. They SHALL carry `Delegate=io` only when the unit delegates a list of controllers that names `cpu` and not `io`. A drop-in with nothing to set SHALL NOT exist. A failure to write a drop-in, or to reload systemd for one, SHALL be a warning and SHALL NOT fail the command, and the next run SHALL try again. A rollback SHALL keep the drop-ins.

#### Scenario: An operator's own values

- **WHEN** the unit file sets `MemoryLow=` and `Delegate=no`
- **THEN** the service drop-in sets neither

#### Scenario: An operator's own slice file

- **WHEN** `/etc/systemd/system/system.slice` sets `MemoryLow=`
- **THEN** `system.slice.d/00-terminay.conf` does not exist after the next `daemon upgrade`

#### Scenario: A drop-in cannot be applied

- **WHEN** writing a drop-in or reloading systemd for it fails during `daemon upgrade`
- **THEN** the command prints a warning and the upgrade completes

#### Scenario: An earlier reload failed

- **WHEN** `daemon upgrade` runs while both drop-ins are right but systemd has not read them
- **THEN** systemd is reloaded

#### Scenario: A unit without delegation

- **WHEN** host setup runs on a machine whose unit has no `Delegate=`
- **THEN** the service drop-in has none either, and the server still asks for the unit to be repaired

### Requirement: Uninstall removes the resource grants

`daemon uninstall` SHALL remove both drop-ins Terminay wrote, and SHALL leave every other file in their directories. One that cannot be removed SHALL be a warning naming its path, and the uninstall SHALL complete.

#### Scenario: Uninstall beside an operator's drop-in

- **WHEN** `daemon uninstall` runs on a system-scope install whose `system.slice.d` also holds an operator's drop-in
- **THEN** neither `00-terminay.conf` exists, and the operator's drop-in does

#### Scenario: A drop-in cannot be removed

- **WHEN** removing one drop-in fails during `daemon uninstall`
- **THEN** the command prints a warning naming it, removes the other, and completes

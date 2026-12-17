## ADDED Requirements

### Requirement: System install grants the server memory and disk priority

For a system-scope install, `daemon install`, `daemon upgrade` run as root, and the host setup a new release runs before it starts SHALL write two root-owned drop-ins and reload systemd when either changed:

- `terminay-server.service.d/00-terminay.conf`, with `MemoryLow=`, `IOWeight=1000`, and `Delegate=io` when the unit delegates a list that names `cpu`
- `system.slice.d/00-terminay.conf`, with `MemoryLow=`

Both `MemoryLow=` values SHALL be 15% of the host's memory and at most 1.5 GiB. A setting that the unit file, or an operator's own `system.slice` file, already names SHALL be left out of the drop-in. A failure to write or reload SHALL be a warning and SHALL NOT fail the command. `daemon uninstall` SHALL remove both drop-ins. A user-scope install SHALL write neither.

#### Scenario: Fresh system install on a 24 GiB host

- **WHEN** `daemon install` runs at system scope on a host with 24 GiB
- **THEN** both drop-ins carry `MemoryLow=1610612736`, the service's also carries `IOWeight=1000` and `Delegate=io`, and systemd is reloaded before the service starts

#### Scenario: Upgrade performed by an older CLI

- **WHEN** an upgrade switches to a release and runs that release's host setup
- **THEN** both drop-ins are in place and systemd is reloaded before the service starts

#### Scenario: Nothing changed

- **WHEN** `daemon upgrade` runs and both drop-ins are already right
- **THEN** neither file is rewritten and systemd is not reloaded for them

#### Scenario: An operator's own values

- **WHEN** the unit file names `MemoryLow=` and `Delegate=no`
- **THEN** the service drop-in names neither

#### Scenario: A drop-in cannot be written

- **WHEN** writing a drop-in fails during `daemon upgrade`
- **THEN** the command prints a warning and the upgrade completes

#### Scenario: Uninstall

- **WHEN** `daemon uninstall` runs on a system-scope install
- **THEN** neither drop-in exists

#### Scenario: User scope

- **WHEN** `daemon install` runs at user scope
- **THEN** no drop-in is written

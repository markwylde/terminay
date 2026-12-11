## ADDED Requirements

### Requirement: Service unit isolates the server from its terminals

The systemd unit that `daemon install` writes SHALL carry `OOMPolicy=continue`, `Delegate=cpu memory pids`, `DelegateSubgroup=server` and `CPUWeight=1000`. A system-scope unit SHALL also carry `OOMScoreAdjust=-500`. A user-scope unit SHALL NOT carry `OOMScoreAdjust`, because a user's service manager cannot lower it.

#### Scenario: Fresh system install

- **WHEN** `daemon install` writes a system-scope unit
- **THEN** the unit contains `OOMPolicy=continue`, `OOMScoreAdjust=-500`, `Delegate=cpu memory pids`, `DelegateSubgroup=server` and `CPUWeight=1000`

#### Scenario: Fresh user install

- **WHEN** `daemon install` writes a user-scope unit
- **THEN** the unit contains `OOMPolicy=continue`, `Delegate=cpu memory pids`, `DelegateSubgroup=server` and `CPUWeight=1000`, and no `OOMScoreAdjust`

### Requirement: Upgrade adds missing isolation directives and keeps an operator's own

`daemon upgrade` SHALL add each isolation directive the existing unit lacks, after its kill mode, and SHALL reload systemd before the service next starts. If the unit has no kill mode, upgrade SHALL add that first. A directive the unit already names SHALL keep its value. Upgrade SHALL make this repair, and restart the service, even when no new release is installed. A rollback SHALL keep the repaired unit.

#### Scenario: A unit missing the directives, with a new release

- **WHEN** `daemon upgrade` installs a new release over a unit that has none of the directives
- **THEN** the unit gains every one of them, and systemd is reloaded before the service starts

#### Scenario: A unit missing the directives, already current

- **WHEN** `daemon upgrade` runs with no newer release, against a unit that has none of the directives
- **THEN** the unit gains every one of them, systemd is reloaded, and the service is restarted

#### Scenario: A unit missing the kill mode too

- **WHEN** `daemon upgrade` runs against a unit with neither `KillMode=process` nor the directives
- **THEN** the unit gains `KillMode=process` followed by every directive

#### Scenario: An operator's own value is kept

- **WHEN** `daemon upgrade` runs against a unit that already contains `OOMPolicy=stop`
- **THEN** the unit still contains `OOMPolicy=stop`, and the directives it lacked are added

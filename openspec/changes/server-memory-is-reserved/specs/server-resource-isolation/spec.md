## MODIFIED Requirements

### Requirement: The server and holders keep their memory under pressure

When delegated with the `memory` controller, the server SHALL set `memory.min` on `server/` to 10% of the memory available to the service and at most 2 GiB, and on `holders/` to 5% and at most 512 MiB, and SHALL set none on `workload/`. Available memory is the smaller of the host's memory and the tightest `memory.max` above the server; when it is unknown the server SHALL set none.

#### Scenario: Protection on a 24 GiB host

- **WHEN** the server starts on a host with 24 GiB
- **THEN** `memory.min` reads 2 GiB in `server/` and 512 MiB in `holders/`, and is not set in `workload/`

#### Scenario: Protection under a tighter service limit

- **WHEN** the server starts on a host with 24 GiB under a unit with `MemoryMax=2G`
- **THEN** `memory.min` is 10% of 2 GiB in `server/` and 5% in `holders/`

#### Scenario: Available memory is unknown

- **WHEN** neither the host's memory nor a limit above the server can be read
- **THEN** no `memory.min` is written

#### Scenario: Nothing else can be reclaimed

- **WHEN** terminals fill a host that has no swap with memory that cannot be evicted, and every level above the server reserves its share
- **THEN** the server's own pages stay in memory, and the kernel ends a process outside `server/` and `holders/`

### Requirement: The startup log says whether memory protection is granted

The kernel honours `memory.min` against the rest of the host only when every group above also grants some. The startup log SHALL report memory protection as granted only when the server set its own `memory.min` and the service group and every group above it, below the root, has a `memory.min` other than 0. A `memory.low` SHALL NOT count, because the kernel reclaims past it once nothing else is left. Otherwise it SHALL report it as not granted.

#### Scenario: Granted at every level

- **WHEN** the server has set its protection, and the service group and `system.slice` each have a `memory.min`, one of them `max`
- **THEN** the startup log reports the protection as granted

#### Scenario: A grant missing above the service

- **WHEN** the service group has a `memory.min` but `system.slice` has none, or only a `memory.low`
- **THEN** the startup log reports the protection as not granted

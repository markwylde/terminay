## ADDED Requirements

### Requirement: Only session holders stay in the holders group

When its control group is delegated, the server SHALL, at startup, move every process in `holders/` that is not a session holder to `workload/strays/`, without signalling it, and SHALL reset a negative out-of-memory score adjustment it carries to 0. A process that cannot be identified SHALL be left where it is. A process that cannot be moved SHALL be logged and SHALL NOT stop the server. `workload/strays/` SHALL be removed at startup once it is empty.

#### Scenario: A shell and an agent in the holders group

- **WHEN** the server starts while `holders/` holds two session holders, a shell and an agent, all with an adjustment of -500
- **THEN** both session holders are still in `holders/` at -500, the shell and the agent are in `workload/strays/` at 0, all four keep running, and the startup log counts two strays

#### Scenario: A process that names the holder's file

- **WHEN** an editor in `holders/` has the session holder's entry file open as an argument
- **THEN** it is moved to `workload/strays/`

#### Scenario: A process that cannot be identified

- **WHEN** the command line of a process in `holders/` cannot be read
- **THEN** the process stays in `holders/`

#### Scenario: A process that cannot be moved out

- **WHEN** moving a process out of `holders/` fails
- **THEN** the server logs the failure, moves the others, and keeps running

#### Scenario: Strays that have ended

- **WHEN** the server starts after every process in `workload/strays/` has ended
- **THEN** `workload/strays/` no longer exists

### Requirement: The server and holders keep their memory under pressure

When delegated with the `memory` controller, the server SHALL set `memory.low` on `server/` to 10% of the memory available to the service and at most 1 GiB, and on `holders/` to 5% and at most 512 MiB, and SHALL set none on `workload/`. Available memory is the smaller of the host's memory and the tightest `memory.max` above the server; when it is unknown the server SHALL set none.

#### Scenario: Protection on a 24 GiB host

- **WHEN** the server starts on a host with 24 GiB
- **THEN** `memory.low` reads 1 GiB in `server/` and 512 MiB in `holders/`, and is not set in `workload/`

#### Scenario: Protection under a tighter service limit

- **WHEN** the server starts on a host with 24 GiB under a unit with `MemoryMax=2G`
- **THEN** `memory.low` is 10% of 2 GiB in `server/` and 5% in `holders/`

#### Scenario: Available memory is unknown

- **WHEN** neither the host's memory nor a limit above the server can be read
- **THEN** no `memory.low` is written

### Requirement: The startup log says whether memory protection is granted

The kernel honours `memory.low` against the rest of the host only when every group above also grants some. The startup log SHALL report memory protection as granted only when the server set its own `memory.low` and the service group and every group above it, below the root, has a `memory.low` or `memory.min` other than 0. Otherwise it SHALL report it as not granted.

#### Scenario: Granted at every level

- **WHEN** the server has set its protection, and the service group and `system.slice` each have a `memory.low`, one of them `max`
- **THEN** the startup log reports the protection as granted

#### Scenario: A grant missing above the service

- **WHEN** the service group has a `memory.low` but `system.slice` has none
- **THEN** the startup log reports the protection as not granted

### Requirement: The server and holders get disk time ahead of the workload

When the service group offers the `io` controller, the server SHALL enable it for the service group's direct children only, and SHALL set an IO weight of 1000 on `server/` and `holders/` in each IO weight file the kernel provides, `io.weight` and `io.bfq.weight`. It SHALL leave `workload/` at the kernel's default of 100. When `io` is not offered, the server SHALL run without it and SHALL NOT report a failure.

#### Scenario: The io controller is delegated

- **WHEN** the server starts with `io` among the service group's controllers, on a kernel that provides both weight files
- **THEN** both are set to 1000 in `server/` and `holders/`, and neither is written in `workload/`

#### Scenario: The io controller is not delegated

- **WHEN** the service group offers only `cpu`, `memory` and `pids`
- **THEN** no IO weight is written and the startup log names no failure for it

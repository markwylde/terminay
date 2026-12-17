## ADDED Requirements

### Requirement: Only session holders stay in the holders group

When its control group is delegated, the server SHALL, at startup, move every process in `holders/` that is not a session holder to `workload/strays/`, without signalling it. A process that cannot be identified SHALL be left where it is. A process that cannot be moved SHALL be logged and SHALL NOT stop the server. `workload/strays/` SHALL exist only while it is needed: it is removed at startup once it is empty.

#### Scenario: A shell and an agent in the holders group

- **WHEN** the server starts while `holders/` holds two session holders, a shell and an agent
- **THEN** both session holders are still in `holders/`, the shell and the agent are in `workload/strays/`, and all four keep running

#### Scenario: A process that names the holder's file

- **WHEN** an editor in `holders/` has the session holder's entry file open as an argument
- **THEN** it is moved to `workload/strays/`

#### Scenario: A process that cannot be identified

- **WHEN** the command line of a process in `holders/` cannot be read
- **THEN** the process stays in `holders/`

#### Scenario: A process that cannot be moved out

- **WHEN** moving a process out of `holders/` fails
- **THEN** the server logs the failure, moves the others, and keeps running

### Requirement: The server and holders keep their memory under pressure

When delegated with the `memory` controller, the server SHALL set `memory.low` on `server/` to 10% of the memory available to the service and at most 1 GiB, and on `holders/` to 5% and at most 512 MiB. It SHALL set none on `workload/`. When the available memory is unknown it SHALL set none. The startup log SHALL say whether the protection is granted, which it is only when the service group and every group above it, up to the root, has a non-zero `memory.low` or `memory.min`.

#### Scenario: Protection on a 24 GiB host

- **WHEN** the server starts on a host with 24 GiB
- **THEN** `memory.low` reads 1 GiB in `server/` and 512 MiB in `holders/`, and is not set in `workload/`

#### Scenario: Protection on a small host

- **WHEN** the server starts where 2 GiB is available to the service
- **THEN** `memory.low` is 10% of it in `server/` and 5% in `holders/`

#### Scenario: A grant missing above the service

- **WHEN** the service group has a `memory.low` but `system.slice` has none
- **THEN** the startup log says the memory protection is not granted

### Requirement: The server and holders get disk time ahead of the workload

When the service group offers the `io` controller, the server SHALL enable it for its direct groups and SHALL set an IO weight of 1000 on `server/` and `holders/`, leaving `workload/` at the kernel's default of 100. When `io` is not offered, the server SHALL run without it and SHALL NOT report a failure.

#### Scenario: The io controller is delegated

- **WHEN** the server starts with `io` among the service group's controllers
- **THEN** `io.weight` is 1000 in `server/` and `holders/`, and the server has written none in `workload/`

#### Scenario: The io controller is not delegated

- **WHEN** the service group offers only `cpu`, `memory` and `pids`
- **THEN** no IO weight is written and the startup log names no failure for it

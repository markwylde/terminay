# server-resource-isolation Specification

## Purpose

Keep the standalone server, its session holders and their terminals usable when the processes a terminal starts exhaust memory or CPU. On Linux under systemd, the server owns a delegated control group: the server and holders run in protected groups, and terminals, extensions and the server desktop run in a lower-weight, throttled workload group where an out-of-memory kill takes the offending process, not the service.

## Requirements

### Requirement: Terminal processes killed for memory leave the server running

A standalone server running as a systemd service SHALL keep running when the kernel's out-of-memory killer ends a process started from one of its terminals. The service manager SHALL log the kill and SHALL NOT stop, restart or kill the service because of it.

#### Scenario: A test browser started in a terminal is killed for memory

- **WHEN** the host runs out of memory and the kernel kills a browser that a command in a terminal started
- **THEN** the server's process ID is unchanged, connected clients stay connected, and every other terminal keeps its shell and output

#### Scenario: Every process in one terminal is killed

- **WHEN** the out-of-memory killer ends the shell of one terminal together with everything it started
- **THEN** only that terminal ends, and the server and every other terminal keep running

### Requirement: Only the server and session holders are protected from the out-of-memory killer

When the server runs with a negative out-of-memory score adjustment, its session holders SHALL keep it, and every other process SHALL run at 0 whether or not the control group is delegated. This covers terminal shells from before they execute, the extension host and what it starts, the server-desktop holder and what it starts, and the AI command-line provider. A process whose adjustment cannot be reset SHALL still start.

#### Scenario: A terminal on a protected server

- **WHEN** a terminal opens while the server's adjustment is -500
- **THEN** `/proc/<pid>/oom_score_adj` reads `-500` for the server and the session holder, and `0` for the shell and anything it starts

#### Scenario: Protection without a delegated control group

- **WHEN** the server's adjustment is -500 but its control group is not delegated
- **THEN** the shell and anything it starts still read `0`

#### Scenario: Server children

- **WHEN** the extension host, a language server, the server-desktop holder, or the AI command-line provider starts under a server whose adjustment is -500
- **THEN** its `/proc/<pid>/oom_score_adj` reads `0`

### Requirement: The server keeps its work in its own control groups

When its control group is delegated, the server SHALL keep itself in `server/` and session holders in `holders/`. It SHALL put each terminal's process tree in `workload/sessions/<session id>/`, extension hosts in `workload/extensions/`, and the server-desktop holder in `workload/desktop/`. Processes found in the service's top-level group at startup SHALL be moved to `adopted/` without being signalled.

#### Scenario: Placement after startup

- **WHEN** the service has started, launched a session holder, an extension host and the server desktop, and opened a terminal
- **THEN** `/proc/<pid>/cgroup` names `server`, `holders`, `workload/extensions`, `workload/desktop` and `workload/sessions/<session id>` respectively

#### Scenario: Processes in the top-level group are adopted

- **WHEN** the service starts while its top-level group still holds session holders and shells
- **THEN** those processes are in `adopted/`, keep running, and their terminals stay attachable

#### Scenario: A process that cannot be moved

- **WHEN** a process in the top-level group cannot be moved
- **THEN** the server logs it, runs without resource controllers, and terminals still get their own groups and an adjustment of 0

### Requirement: The server writes only inside its own subtree

The server SHALL create groups and move processes only inside the service's own delegated subtree. In the service's top-level group it SHALL write only `cgroup.procs` and `cgroup.subtree_control`, never a control file that belongs to the service manager.

#### Scenario: The service group's own limits

- **WHEN** the layout is prepared under a unit with `MemoryMax=10G`
- **THEN** the service group's `memory.max` still reads the value systemd wrote, and every write the server made was under the service group

### Requirement: A terminal's process tree is born in its own group

A terminal's shell SHALL join its session's group before it executes, so every process it starts begins inside that group. The shell is the process whose ID the server reports. Its foreground name before any command runs is the configured shell. A shell that cannot be found SHALL fail as it would without isolation.

#### Scenario: A shell and its child

- **WHEN** a terminal opens and its shell starts a child process
- **THEN** both name `workload/sessions/<session id>` in `/proc/<pid>/cgroup`, and the terminal's reported process ID is the shell's

#### Scenario: A shell that does not exist

- **WHEN** a terminal is opened with a shell path that does not exist
- **THEN** opening the terminal fails with the same error as without isolation

#### Scenario: Nothing from the join reaches the terminal

- **WHEN** the shell cannot join its group or reset its score
- **THEN** it starts anyway and the terminal shows nothing about it

#### Scenario: A shell named without a path

- **WHEN** a shell profile names `fish` and `fish` is on the terminal's PATH
- **THEN** the shell starts in `workload/sessions/<session id>` at score 0

#### Scenario: A script in the foreground

- **WHEN** the shell runs a `#!/bin/sh` script in the foreground
- **THEN** the terminal reports the script running, not an idle shell

#### Scenario: A session id in the server's format

- **WHEN** the server opens a terminal whose session id is `fierce-maple:session:12`
- **THEN** its shell and everything it starts name `workload/sessions/fierce-maple:session:12` in `/proc/<pid>/cgroup`, not `holders`

### Requirement: Session groups are removed once empty

A session's group SHALL be removed after its terminal has ended and no process is left in it. A group that still holds a process SHALL be kept. Empty groups of sessions that no longer exist SHALL be removed when a holder or the server starts, unless they were created in the last minute. `adopted/` SHALL be removed at startup once it is empty.

#### Scenario: An ended terminal

- **WHEN** a terminal's shell exits or the terminal is closed, and no process remains in its group
- **THEN** its `workload/sessions/<session id>` group no longer exists

#### Scenario: A background process outlives its shell

- **WHEN** a terminal's shell exits while a process it started keeps running
- **THEN** the group is kept until that process ends, and is removed at the next startup after it

### Requirement: The server and holders get CPU ahead of the workload

When delegated, the server SHALL enable each of the `cpu`, `memory` and `pids` controllers that the service group offers, one at a time, and log any it cannot enable. CPU weights SHALL be:
- `server/` and `holders/`: 1000
- `workload/`: 100

#### Scenario: Weights after startup

- **WHEN** the service has started with a delegated control group offering all three controllers
- **THEN** `cpu.weight` reads `1000` in `server/` and `holders/` and `100` in `workload/`

#### Scenario: A controller is not offered

- **WHEN** the service group offers `memory` and `pids` but not `cpu`
- **THEN** `memory` and `pids` are enabled, the missing `cpu` is logged, and no CPU weight is written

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

### Requirement: The server and holders get disk time ahead of the workload

When the service group offers the `io` controller, the server SHALL enable it for the service group's direct children only, and SHALL set an IO weight of 1000 on `server/` and `holders/` in each IO weight file the kernel provides, `io.weight` and `io.bfq.weight`. It SHALL leave `workload/` at the kernel's default of 100. When `io` is not offered, the server SHALL run without it and SHALL NOT report a failure.

#### Scenario: The io controller is delegated

- **WHEN** the server starts with `io` among the service group's controllers, on a kernel that provides both weight files
- **THEN** both are set to 1000 in `server/` and `holders/`, and neither is written in `workload/`

#### Scenario: The io controller is not delegated

- **WHEN** the service group offers only `cpu`, `memory` and `pids`
- **THEN** no IO weight is written and the startup log names no failure for it

### Requirement: The workload is throttled before the host runs out of memory

When delegated, the server SHALL set `memory.high` on `workload/`, so that the kernel throttles and reclaims the workload rather than letting it exhaust the host. By default the value is 80% of the smaller of the host's memory and the tightest `memory.max` above the server.

#### Scenario: Default throttle bounded by the service limit

- **WHEN** the host has 24 GiB, the unit sets `MemoryMax=10G`, and `TERMINAY_SESSIONS_MEMORY_HIGH` is unset
- **THEN** `workload/memory.high` holds 8 GiB, as the kernel rounds it

### Requirement: The workload throttle is configurable

`TERMINAY_SESSIONS_MEMORY_HIGH` SHALL set the throttle. It accepts a percentage greater than 0 and at most 100 (such as `70%`), a whole number of bytes with an optional case-insensitive `K`, `M`, `G` or `T` suffix in powers of 1024, or `max` for no throttle. `server start` SHALL exit with an error naming the variable and its accepted forms when the value is invalid, on every platform.

#### Scenario: Explicit values

- **WHEN** `TERMINAY_SESSIONS_MEMORY_HIGH` is `50%`, `8G` or `max` on a host with 16 GiB
- **THEN** `workload/memory.high` holds 8 GiB, 8 GiB or `max` respectively

#### Scenario: Invalid value

- **WHEN** `TERMINAY_SESSIONS_MEMORY_HIGH=lots` and `server start` runs
- **THEN** it exits with an error naming the variable and its accepted forms

### Requirement: Without a delegated control group the server runs unchanged

The server SHALL build the layout only when all of these hold:
- it runs on Linux under cgroup v2
- its own group is a leaf named `server`
- it can write the parent's `cgroup.procs` and `cgroup.subtree_control`
- `/bin/sh` is executable

Otherwise terminals SHALL open as they would without it, and a server started by systemd on Linux SHALL log once that resource isolation is inactive and why. A server started any other way SHALL write nothing about it.

#### Scenario: A container, desktop app or other platform

- **WHEN** the server runs in a container, under the desktop app, or on macOS or Windows
- **THEN** terminals open as before, and the server writes nothing about resource isolation

#### Scenario: A systemd unit without delegation

- **WHEN** the server is started by systemd on Linux and its group is not a delegated `server` leaf
- **THEN** the log says once that resource isolation is inactive and why

#### Scenario: A setting cannot be written

- **WHEN** writing `workload/memory.high` fails
- **THEN** the server logs the failure and keeps running, keeps the rest of the layout, and terminals open normally

### Requirement: Only holders in place take new terminals

When the server's group is delegated, a session holder running outside `holders/` SHALL NOT take new terminals. It is drained the way an unhealthy holder is, and keeps the terminals it already holds until they end.

#### Scenario: A holder in the top-level group

- **WHEN** the service starts with a holder of the same build that it adopts into `adopted/`
- **THEN** that holder keeps its terminals and they stay attachable, and the next new terminal starts in a new holder in `holders/`

### Requirement: A server whose unit lacks isolation asks for it to be repaired

A system-scope server SHALL ask the upgrade helper to repair its unit when systemd reports that its own unit lacks `OOMPolicy=continue` or delegation. It asks at most once per boot, the same way it asks for a private `/tmp` repair, and `daemon status` reports that a repair was requested or is needed.

#### Scenario: A unit without the directives

- **WHEN** a system-scope server starts under a unit with `OOMPolicy=stop` and no delegation, and the upgrade helper is installed
- **THEN** the server writes the helper's request once this boot, and the helper's run adds the directives and restarts the service

#### Scenario: An operator chose the setting

- **WHEN** the unit file or one of its drop-ins sets `OOMPolicy=stop` or `Delegate=no` itself
- **THEN** the server does not ask for that setting to be repaired

## MODIFIED Requirements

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

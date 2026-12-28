## MODIFIED Requirements

### Requirement: Capture lifecycle boundaries

Automatic capture SHALL start at the privileged PTY creation boundary before the shell can produce its first output event. The first known dimensions SHALL be written to the header and a later fit SHALL emit an `r` event. Output SHALL be recorded once at the server PTY boundary before fan-out to clients. Authorized writes SHALL be recorded once at the server input boundary when input capture is enabled, before they are written to the PTY. Terminal exit SHALL finalize the recording exactly once.

#### Scenario: First shell output
- **WHEN** a terminal with automatic capture enabled starts
- **THEN** capture is already active before the shell's first output event

#### Scenario: First shell output from a workspace terminal
- **WHEN** a client creates a workspace terminal and **Record new terminals** is enabled on the owning server
- **THEN** its recording retains the first shell output exactly once, including output emitted before the client receives the creation reply

#### Scenario: A short-lived workspace terminal
- **WHEN** a workspace terminal with automatic capture enabled prints output and exits before the creation reply
- **THEN** the cast contains the output and is finalized with the terminal's exit result

#### Scenario: A delayed start reaches an ended workspace terminal
- **WHEN** a recording start request reaches a workspace terminal after it has exited
- **THEN** the server leaves any completed recording intact and creates no recording for the ended terminal

#### Scenario: Recording cannot start for a workspace terminal
- **WHEN** the automatic recorder cannot start for a workspace terminal
- **THEN** the terminal still starts

#### Scenario: A workspace terminal cannot spawn
- **WHEN** a workspace terminal's PTY fails to spawn after automatic recording starts
- **THEN** the recording is finalized as failed

#### Scenario: Workspace recording state is reconciled
- **WHEN** recording starts, stops, or fails for a workspace terminal
- **THEN** its canonical workspace panel shows the recording state reported by the owning server

#### Scenario: Terminal resized after start
- **WHEN** the terminal fits to a new size after the header is written
- **THEN** an `r` event records the new dimensions

#### Scenario: Output fan-out
- **WHEN** output reaches multiple clients
- **THEN** it is recorded once at the server PTY boundary

#### Scenario: Accepted input
- **WHEN** a client writes input over the terminal protocol to a recorded server terminal with input capture enabled
- **THEN** the server writes it to the PTY and records it once as an `i` event

#### Scenario: Input ahead of the output it provokes
- **WHEN** an input makes the program print a password prompt before the write completes
- **THEN** the input's `i` event precedes the prompt's `o` event, and the password typed next is filtered as sensitive input

#### Scenario: Terminal query reply
- **WHEN** the server writes its own reply to a program's terminal query into the PTY
- **THEN** no `i` event is recorded for it

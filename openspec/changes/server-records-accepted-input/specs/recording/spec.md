## MODIFIED Requirements

### Requirement: Input recording consent

Input recording SHALL be a separate setting and SHALL default to disabled. The server's input recording setting SHALL decide, at each input event, whether that input is recorded, and a recording SHALL NOT capture more input than that setting allows; a recording that declines input capture SHALL capture none. When disabled, typed input SHALL NOT be written as `i` events. The UI SHALL explain that enabled input recording can capture passwords, tokens, and other secrets, and Terminay SHALL NOT claim to detect secret prompts reliably. Paste, macros, dictation insertion, MCP writes, and remote writes SHALL follow the same input-recording policy as keyboard input. Changing input capture SHALL affect later events and SHALL NOT rewrite an existing recording.

#### Scenario: Input capture disabled
- **WHEN** input recording is disabled
- **THEN** no `i` events are written for keyboard, paste, macro, dictation, MCP, or remote writes

#### Scenario: Input capture enabled
- **WHEN** input recording is enabled and the server accepts input into a recorded terminal
- **THEN** that input is written as an `i` event in the terminal's recording

#### Scenario: Recording declines input capture
- **WHEN** input recording is enabled on the server and a recording is started with input capture declined
- **THEN** no `i` events are written for that recording

#### Scenario: Recording asks for input the server does not allow
- **WHEN** input recording is disabled on the server and a recording is started asking to capture input
- **THEN** no `i` events are written for that recording

#### Scenario: Enabling input capture
- **WHEN** a user enables input recording
- **THEN** the UI explains that passwords, tokens, and other secrets can be captured and that reliable secret detection is not claimed

#### Scenario: Disabling mid-recording
- **WHEN** input capture is disabled during an active recording
- **THEN** later events omit input and already-written events are not rewritten

### Requirement: Capture lifecycle boundaries

Automatic capture SHALL start at the privileged PTY creation boundary before the shell can produce its first output event. The first known dimensions SHALL be written to the header and a later fit SHALL emit an `r` event. Output SHALL be recorded once at the server PTY boundary before fan-out to clients. Authorized writes SHALL be recorded once at the server input boundary when input capture is enabled, before they are written to the PTY. Terminal exit SHALL finalize the recording exactly once.

#### Scenario: First shell output
- **WHEN** a terminal with automatic capture enabled starts
- **THEN** capture is already active before the shell's first output event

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

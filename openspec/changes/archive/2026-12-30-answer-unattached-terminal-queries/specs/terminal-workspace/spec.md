## MODIFIED Requirements

### Requirement: Non-interactive sources do not own presentation

Server-authorized non-interactive sources such as macros, dictation, and MCP SHALL retain their own scoped command authorization and SHALL enter the same ordered input queue, but SHALL NOT acquire presentation ownership. Automatic terminal replies SHALL NOT be identified by filtering particular escape strings; the complete emulator input stream SHALL be gated so two renderers cannot answer one PTY query and inject duplicate control responses.

For live PTY output, the terminal SHALL answer supported standard queries, including device attributes, device status and cursor position, and terminal colors. A controlling attachment that receives the live output owns its replies. When no controlling attachment receives the output and the server has valid emulation state, the owning server SHALL answer from that state. Presenting the same bytes from a checkpoint or retained output SHALL NOT cause a second reply. Server-generated replies SHALL go only to the originating live PTY and SHALL NOT count as user input or recording input. Clipboard queries remain unanswered. The OSC 7501 program-status capability continues to use its own server reply path.

#### Scenario: Macro sends input

- **WHEN** a macro, dictation, or MCP source sends input
- **THEN** it enters the same ordered input queue under its own scoped authorization
- **AND** it does not acquire presentation ownership

#### Scenario: PTY queries the emulator

- **WHEN** the PTY issues a query that the emulator answers automatically
- **THEN** gating the complete emulator input stream prevents a second renderer from injecting a duplicate control response

#### Scenario: A background program asks before any tab attaches

- **WHEN** a program writes a cursor position query to a running PTY before a controlling tab attaches
- **THEN** the program receives one report for the current cursor position without waiting for an attach

#### Scenario: A controller receives a live query

- **WHEN** a controlling tab receives the live output containing a query
- **THEN** that controller can answer it once, and the server and observers send no reply

#### Scenario: A display renders previously processed output

- **WHEN** an attachment renders retained output, or takes control after receiving output as an observer
- **THEN** it sends no reply for a query the server or another controller owned

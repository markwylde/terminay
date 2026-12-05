## ADDED Requirements

### Requirement: Terminal program status for session sources

A running session source SHALL be able to subscribe to terminal program status through `onTerminalProgramStatus(listener)` on its start context, which SHALL return a disposable. For each OSC 7501 program status payload a server terminal emits, other than the capability query, the host SHALL deliver `{ terminal, shellPid, payload }`. `terminal` is an opaque id, stable for that terminal's life and unique among the server's terminals. `shellPid` is the terminal's shell process id, absent until it is known. `payload` is the text after `7501;`. A payload over 4096 bytes SHALL be dropped, not truncated. The host SHALL deliver `{ terminal, closed: true }` once when that terminal exits or is closed. The host SHALL NOT deliver any other terminal output.

#### Scenario: Record forwarded

- **WHEN** a terminal running OpenCode emits `ESC ] 7501 ; state=working:id=ses_1:app=opencode ST`
- **THEN** each subscribed session source receives that payload with the terminal's opaque id and shell pid

#### Scenario: Other output is never forwarded

- **WHEN** a terminal emits ordinary text, a title, an `OSC 9;4` progress report or the OSC 7501 capability query
- **THEN** no session source receives it

#### Scenario: Oversized payload

- **WHEN** a terminal emits an OSC 7501 payload of 5000 bytes
- **THEN** no session source receives it

#### Scenario: Terminal ends

- **WHEN** a terminal exits
- **THEN** each subscribed session source receives one close notice for its opaque id

#### Scenario: Unsubscribed

- **WHEN** a source disposes its subscription, or the source stops
- **THEN** it receives no further records

### Requirement: Terminal program status replay

The host SHALL keep, per running terminal, the latest root record (a payload with no `id`) and the latest record per child `id`, including a child's `state=clear`, reading only the `id` and `state` fields. A root `state=clear` SHALL discard that terminal's child records. The host SHALL keep at most 64 child ids per terminal, discarding the least recently updated. A new subscription SHALL first receive each running terminal's replay state, root before children, and then live records in order. A terminal's replay state SHALL be discarded when the terminal ends.

#### Scenario: Late subscriber

- **WHEN** a source subscribes after a terminal reported `state=working:id=ses_1`
- **THEN** it receives that record before any later record from the terminal

#### Scenario: Idle session still replayed

- **WHEN** a terminal reported `state=working:id=ses_1` then `state=clear:id=ses_1`, and a source subscribes
- **THEN** it receives `state=clear:id=ses_1`

#### Scenario: Program exited

- **WHEN** a terminal reported child records and then a root `state=clear`, and a source subscribes
- **THEN** it receives only the root `state=clear`

#### Scenario: Many ids

- **WHEN** a program reports 100 distinct child ids without clearing them
- **THEN** a new subscriber receives the 64 most recently updated

## MODIFIED Requirements

### Requirement: Agent observation permission

A session source SHALL require the `agent-observation` permission, and an MCP install target SHALL require the `mcp-registration` permission. `agent-observation` SHALL authorize session-snapshot publication, receipt of the enabled harness set, and receipt of terminal program status records. `mcp-registration` SHALL authorize receipt of the Terminay MCP server command. Neither SHALL grant client authority or direct canonical-store mutation.

#### Scenario: Missing permission

- **WHEN** a package declares a session source without `agent-observation`, or an MCP install target without `mcp-registration`
- **THEN** manifest validation fails

#### Scenario: Permission scope

- **WHEN** `agent-observation` is granted
- **THEN** it authorizes session-snapshot publication, the enabled harness set and terminal program status receipt only

### Requirement: Public extension API exclusions

The API MUST NOT expose raw application-protocol handlers, operation policies,
workspace snapshots, arbitrary vault ids, other extension instances,
authenticated client envelopes, UI-bundle internals, terminal data outside the
broker-issued terminal scope, canonical store mutation, renderer hooks, or native
host APIs. The one exception to the terminal-scope rule is OSC 7501 program
status delivered to session sources under `agent-observation`.

#### Scenario: Terminal data outside scope

- **WHEN** an extension requests terminal data outside its broker-issued terminal
  scope
- **THEN** the request is refused

#### Scenario: Direct canonical mutation

- **WHEN** an extension attempts to mutate the canonical store directly
- **THEN** no such API exists and the attempt fails

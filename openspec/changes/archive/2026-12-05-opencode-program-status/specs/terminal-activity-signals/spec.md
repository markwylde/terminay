## ADDED Requirements

### Requirement: OSC 7501 program status capability reply

When a program in a terminal sends the OSC 7501 capability query, `ESC ] 7501 ; ? ST` or the same query terminated by `BEL`, the server SHALL answer on that terminal's PTY with `ESC ] 7501 ; ? : states=idle,working,done,blocked,error : kinds=permission,question,auth ST`, without the spaces. The server SHALL answer from the server, whether or not any client is attached, and SHALL answer each query once. The reply SHALL NOT count as user input: it SHALL NOT acknowledge, clear attention, settle the session, or open the window in which output is treated as the echo of typing. The server SHALL answer in every session, including one whose activity is provider-authoritative.

#### Scenario: Query answered

- **WHEN** a program writes `ESC ] 7501 ; ? ST` to its terminal
- **THEN** the program reads `ESC ] 7501 ; ?:states=idle,working,done,blocked,error:kinds=permission,question,auth ST` on its input

#### Scenario: No client attached

- **WHEN** a program sends the query while no client is attached to the terminal
- **THEN** the server still answers it

#### Scenario: Reply is not user input

- **WHEN** the server answers the query in a session that has unread finished activity
- **THEN** the session stays unread and its attention is unchanged

### Requirement: OSC 7501 program status signal

`ESC ] 7501 ; <fields> BEL/ST` SHALL be parsed as a program status report, where `<fields>` is a `:`-separated list of `key=value` pairs. Only the root record SHALL be a signal: a report that carries a non-empty `id` field describes one of the program's sub-tasks and SHALL be ignored. The `state` field SHALL be one of `idle`, `working`, `done`, `blocked`, `error` or `clear`; a report with any other or no `state` SHALL be ignored. Other fields SHALL NOT change activity. A program status report SHALL never be a notification.

#### Scenario: Sub-task records are ignored

- **WHEN** a program reports `state=working:id=ses_1:app=opencode`
- **THEN** terminal activity is unchanged

#### Scenario: Malformed report

- **WHEN** a terminal emits `OSC 7501;state=busy` or `OSC 7501;app=opencode`
- **THEN** it is neither program status nor a notification

### Requirement: Program status claim

While a program status claim is active, it SHALL be the terminal's activity: `working` is working; `blocked` is idle with attention, because the program waits on the user; `idle`, `done` and `error` are finished. A transition from `working` to a finished state, and any `done` or `error` report, SHALL mark the terminal unread unless the user typed within the input-echo window. Leaving `blocked` for any other state SHALL withdraw the attention it raised. A `clear` report, the spawned shell owning the foreground again, or PTY exit SHALL end the claim, and activity SHALL then come from the remaining evidence.

#### Scenario: Turn runs and finishes

- **WHEN** a program reports `state=idle`, then `state=working`, then `state=idle`
- **THEN** the terminal reads finished, then working, then finished and unread

#### Scenario: Program waits for the user

- **WHEN** a program reports `state=blocked:kind=permission`
- **THEN** the terminal is idle with attention

#### Scenario: Program exits

- **WHEN** a program that reported `state=idle` reports `state=clear`, or the shell returns to the foreground without a `clear`
- **THEN** the program's claim ends and activity comes from the remaining evidence

## MODIFIED Requirements

### Requirement: Authority and fallback order

For a terminal session Terminay SHALL use the first available source in order: process-bound provider journals for a recognized Codex session, which produce canonical agent events and are the sole source of that agent's operational state; structured terminal signals (`OSC 7501` program status, `OSC 9;4` progress, `OSC 133`/`633` shell command markers, notifications, `BEL`, and foreground-process changes) when no journal-backed agent entry exists; and recent raw output only when neither an authoritative agent entry nor a claimed structured-signal interpreter is available.

#### Scenario: Journal available

- **WHEN** a process-bound provider journal exists for a recognized session
- **THEN** its canonical agent events are the sole source of that agent's operational state

#### Scenario: No journal but structured signals present

- **WHEN** no journal-backed agent entry exists and structured terminal signals are present
- **THEN** the structured signals determine fallback activity

#### Scenario: Neither journal nor interpreter

- **WHEN** neither an authoritative agent entry nor a claimed structured-signal interpreter is available
- **THEN** recent raw output determines fallback activity

### Requirement: Fallback interpreter profiles

Fallback interpretation SHALL remain provider-aware only to avoid known false positives and SHALL NOT be the canonical agent-driver layer. The generic interpreter SHALL prioritize an active program status claim, then active progress, then an executing shell command, then foreground-process evidence, then raw output. While a program status claim is active, an executing shell command and foreground-process evidence SHALL NOT make the terminal working, because the program inside that command reports its own state. The legacy Claude Code interpreter SHALL treat `OSC 9;4` as a turn boundary and ignore cosmetic output after progress clears. The legacy Codex interpreter SHALL treat a notification as a turn boundary and ignore spinner output after the boundary. These profiles SHALL apply only when the session has no authoritative journal-backed agent entry.

#### Scenario: Generic interpreter precedence

- **WHEN** the generic interpreter evaluates a session
- **THEN** it prioritizes an active program status claim, then active progress, then an executing shell command, then foreground-process evidence, then raw output

#### Scenario: Idle program in the foreground

- **WHEN** a program that reported `state=idle` keeps the foreground of a terminal whose shell marked its command as executing
- **THEN** the terminal reads finished, not working

#### Scenario: Profile on a journal-backed session

- **WHEN** a session has an authoritative journal-backed agent entry
- **THEN** no interpreter profile applies to it

#### Scenario: Trailing cosmetic output

- **WHEN** progress clears and cosmetic output continues under the Claude Code interpreter
- **THEN** the turn boundary stands and working does not restart

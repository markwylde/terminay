## MODIFIED Requirements

### Requirement: Authority and fallback order

For a terminal session Terminay SHALL use the first available source in order: process-bound provider journals for a recognized Codex session, which produce canonical agent events and are the sole source of that agent's operational state; structured terminal signals (`OSC 9;4` progress, `OSC 133`/`633` shell command markers, notifications, `BEL`, and foreground-process changes) when no journal-backed agent entry exists; and recent raw output only when neither an authoritative agent entry nor a claimed structured-signal interpreter is available.

A journal-backed agent entry governs a terminal only while an agent root is bound to it. Once none is, because the last one was removed or unbound or agent integration was switched off, the fallback sources SHALL describe the terminal again. An agent result the user has not seen SHALL then stay unread, unless it was lost with its observer; nothing else the agent left, attention included, SHALL be left unread.

#### Scenario: Journal available

- **WHEN** a process-bound provider journal exists for a recognized session
- **THEN** its canonical agent events are the sole source of that agent's operational state

#### Scenario: No journal but structured signals present

- **WHEN** no journal-backed agent entry exists and structured terminal signals are present
- **THEN** the structured signals determine fallback activity

#### Scenario: Neither journal nor interpreter

- **WHEN** neither an authoritative agent entry nor a claimed structured-signal interpreter is available
- **THEN** recent raw output determines fallback activity

#### Scenario: Ordinary command after the agent quits

- **WHEN** a terminal's agent quits and a command then runs there and rings the bell
- **THEN** the terminal shows working and then attention

#### Scenario: Raw output after the agent quits

- **WHEN** an agent that emitted progress markers quits and the terminal then produces output with no structured markers
- **THEN** the terminal shows working

#### Scenario: Unseen result survives the agent quitting

- **WHEN** an agent is `done` and unacknowledged and its entry is removed
- **THEN** the terminal stays unread

#### Scenario: Seen result is not raised again

- **WHEN** the user has seen an agent's result, the agent process then exits, and its entry is removed
- **THEN** the terminal is not unread

#### Scenario: Unfinished agent quits

- **WHEN** the entry of a `working` or `waiting` agent is removed
- **THEN** the terminal is not left unread or in attention

#### Scenario: Observer lost

- **WHEN** the observer of a terminal's agent is lost
- **THEN** the terminal returns to its own evidence and reports nothing

#### Scenario: Another agent still bound

- **WHEN** one of two agent roots bound to a terminal is removed
- **THEN** the terminal stays with agent status

#### Scenario: Agent integration switched off

- **WHEN** agent integration is switched off while a terminal has an agent entry
- **THEN** later commands and bells in that terminal are reported

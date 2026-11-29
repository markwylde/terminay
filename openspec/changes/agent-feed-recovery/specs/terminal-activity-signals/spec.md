## ADDED Requirements

### Requirement: Unknown activity while agent observation is unsettled

Agent observation SHALL be unsettled while a session source of an enabled extension is expected and is not live, or a live one has an enabled harness pending or failed. It SHALL be settled when agent status is off. While it is unsettled, a terminal with no authoritative agent entry, whose only evidence of work is an executing command or a foreground process, SHALL be **unknown** unless it has progress, or output within the raw-output window. Output that follows input or a resize SHALL NOT count. An unknown terminal's status SHALL be idle and marked uncertain. Unknown SHALL NOT be inferred from a process name.

#### Scenario: Idle agent while the source reconnects
- **WHEN** a kept terminal runs an idle agent CLI and the source has not recovered after a restart
- **THEN** the terminal is unknown, not working

#### Scenario: Harness failed
- **WHEN** the source is live, Claude Code has failed, and an idle `claude` runs in a terminal
- **THEN** that terminal is unknown

#### Scenario: Command that is producing output
- **WHEN** a build prints output while observation is unsettled
- **THEN** its terminal is working

#### Scenario: Echo of typing
- **WHEN** a person types into an unknown terminal and it echoes
- **THEN** it stays unknown

#### Scenario: Silent command once settled
- **WHEN** observation settles and a terminal with no agent still runs a silent foreground command
- **THEN** its terminal is working

### Requirement: Becoming or ceasing to be unknown reports nothing

Becoming unknown, or settling, SHALL NOT change attention or recorded acknowledgement, SHALL NOT raise a finished state or notification, and SHALL NOT fire an activity trigger. A command that ends while its terminal is unknown SHALL be reported as any command that ends. Observation SHALL settle only after the sessions published before it are bound to their terminals. Unknown SHALL NOT change foreground-busy state or close protection, and inactivity waits, which read output and agent state, SHALL be unaffected.

#### Scenario: Source settles on an idle agent
- **WHEN** an unknown terminal's agent is reported idle and observation settles
- **THEN** the terminal becomes idle without being working in between, and nothing is reported

#### Scenario: Unsettling while working
- **WHEN** a silent command is working and the source fails
- **THEN** the terminal becomes unknown and nothing is reported

#### Scenario: Command ends while unknown
- **WHEN** a command in an unknown terminal exits 0
- **THEN** it is reported finished as any command is

#### Scenario: Closing an unknown terminal
- **WHEN** a user closes an unknown terminal whose foreground process is running
- **THEN** close protection applies as for any busy terminal

#### Scenario: Wait across unknown
- **WHEN** a three-second inactivity wait spans a terminal becoming unknown and settling
- **THEN** it resolves exactly when it would have without either

### Requirement: Unknown activity presentation

A surface that presents fallback activity SHALL present an unknown terminal with a neutral indicator labelled as unknown, and not as working or finished. Attention SHALL take precedence. **Show indicator for active tabs** SHALL govern the indicator, and a terminal's own activity-indicator and tracking settings SHALL govern it as they do any activity: an untracked unknown terminal SHALL present as idle. A client that does not know the mark SHALL present the terminal as idle and viewed. MCP terminal status SHALL report its activity as `unknown`, tracked or not.

#### Scenario: Untracked unknown terminal
- **WHEN** an untracked terminal is unknown, or tracking is switched off while it is
- **THEN** every surface shows it idle and MCP reports `unknown`

#### Scenario: Indicators off
- **WHEN** **Show indicator for active tabs** is off
- **THEN** an unknown terminal shows no indicator

#### Scenario: Bell while unknown
- **WHEN** an unknown terminal rings a bell
- **THEN** it shows attention

## MODIFIED Requirements

### Requirement: Foreground-process evidence

The PTY host MAY report whether the foreground process differs from the spawned shell. This SHALL be weak evidence for working while agent observation is settled, useful for silent commands, SHALL be evidence for unknown activity while it is not, and MAY help select a terminal-signal interpreter. A process name alone SHALL NOT create an authoritative agent entry or infer a canonical provider state.

#### Scenario: Silent command running

- **WHEN** observation is settled and a non-shell foreground process runs without producing output
- **THEN** foreground-process evidence indicates working

#### Scenario: Recognized process name

- **WHEN** the foreground process name matches a known agent
- **THEN** no authoritative agent entry is created and no canonical provider state is inferred from the name

### Requirement: OSC 133 and OSC 633 command tracking

`ESC ] 133 ; A ST` marks prompt start, `; B` command-line editing, `; C` command executing, and `; D [; exit] ST` command finished. `OSC 633` subcommands `A`, `B`, `C`, and `D` SHALL be aliases and other `633` subcommands SHALL be ignored. `C` without a later `D` or `A` means working, except that a command producing no output is unknown while agent observation is unsettled; `D` ends working and MAY include an exit code. A `D` immediately after `B` without a `C` SHALL be treated as an aborted command and its exit code SHALL be ignored. Exit codes SHALL be retained for control APIs but SHALL NOT add a separate failed colour to terminal tabs.

#### Scenario: Command executes and finishes

- **WHEN** observation is settled and a terminal emits `OSC 133;C` and later `OSC 133;D;0`
- **THEN** fallback activity is working and then finished, and exit code `0` is captured

#### Scenario: Aborted command

- **WHEN** `OSC 133;D` arrives immediately after `OSC 133;B` with no `C`
- **THEN** the command is treated as aborted and its exit code is ignored

#### Scenario: Unknown 633 subcommand

- **WHEN** a terminal emits an `OSC 633` subcommand other than `A`, `B`, `C`, or `D`
- **THEN** it is ignored

#### Scenario: Failed exit code

- **WHEN** a tracked command finishes with a non-zero exit code
- **THEN** the exit code is available to control APIs and no separate failed colour is added to the terminal tab

### Requirement: Interpreter claim disables the raw-output timer

An interpreter that claims a session SHALL disable the raw-output timer for that session, preventing continuously repainting TUIs from oscillating between working and finished. While agent observation is unsettled, recent output SHALL still tell a claimed session with a running command from an unknown one; it SHALL NOT make a session with no running command working.

#### Scenario: Repainting TUI

- **WHEN** an interpreter has claimed a session and the TUI repaints continuously
- **THEN** the raw-output timer is disabled and the session does not oscillate between working and finished

#### Scenario: Output after a command completes
- **WHEN** observation is unsettled and a claimed session prints after its completion marker
- **THEN** the session stays idle

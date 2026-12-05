## MODIFIED Requirements

### Requirement: OSC 9;4 progress signal

`ESC ] 9 ; 4 ; <state> [ ; <progress> ] BEL/ST` SHALL be parsed as progress and never as an `OSC 9` notification; a malformed `OSC 9;4` SHALL be ignored. State `0` ends working; states `1` (normal progress, optionally `0`–`100`), `2` (error progress), `3` (indeterminate), and `4` (paused or warning) mean working. An active progress signal SHALL expire after the configured progress-signal timeout, 15 seconds by default, if it is not refreshed, and SHALL be cleared when the PTY exits.

#### Scenario: Indeterminate then removed

- **WHEN** a terminal emits `OSC 9;4;3` and later `OSC 9;4;0`
- **THEN** fallback activity is working and then finished

#### Scenario: Stale progress

- **WHEN** an active progress signal is not refreshed within the configured progress-signal timeout
- **THEN** it expires and no longer pins fallback activity in the working state

#### Scenario: PTY exit with active progress

- **WHEN** the PTY exits while a progress signal is active
- **THEN** the progress signal is cleared

#### Scenario: OSC 9;4 is never a notification

- **WHEN** a terminal emits `OSC 9;4;...`, well-formed or malformed
- **THEN** it is not interpreted as an `OSC 9` notification

#### Scenario: Malformed progress is ignored

- **WHEN** a terminal emits `OSC 9;4;9`, `OSC 9;4;x` or `OSC 9;4;1;150`
- **THEN** it is neither progress nor a notification

### Requirement: Notifications and bell

The fallback parser SHALL recognize terminal `BEL`, `OSC 9;<message>` excluding ConEmu `OSC 9` subcommands, and `OSC 777;notify;<title>;<body>`. When no authoritative agent entry exists, these MAY set terminal attention for an unfocused terminal, and attention SHALL remain pending until that terminal is viewed or receives user input. For a journal-backed agent, provider events SHALL determine `waiting` and `blocked`; a bell or OSC notification SHALL NOT be an authoritative agent transition.

#### Scenario: Bell on an unfocused non-authoritative terminal

- **WHEN** an unfocused terminal with no authoritative agent entry rings a bell
- **THEN** sticky fallback attention is set until the terminal is viewed or receives user input

#### Scenario: OSC 777 notification

- **WHEN** a terminal emits `OSC 777;notify;<title>;<body>`
- **THEN** the fallback parser recognizes it as a notification

#### Scenario: OSC 9 message notification

- **WHEN** a terminal emits `OSC 9;Build finished`
- **THEN** the fallback parser recognizes it as a notification

## ADDED Requirements

### Requirement: ConEmu OSC 9 subcommands

An `OSC 9` payload whose first `;`-separated field is exactly one of the ConEmu subcommand numbers `1` to `12` SHALL be a ConEmu subcommand and never an `OSC 9;<message>` notification. Subcommand `4` is progress; every other subcommand SHALL be ignored. A payload whose first field is any other text, including a number outside `1` to `12` or a number followed by more text, SHALL remain an `OSC 9;<message>` notification.

#### Scenario: Prompt reports its working directory

- **WHEN** a shell prompt emits `OSC 9;9;<cwd>` each time it is drawn
- **THEN** the fallback parser emits no notification and sets no attention

#### Scenario: Other ConEmu subcommands

- **WHEN** a terminal emits `OSC 9;1;500` or `OSC 9;12`
- **THEN** it is ignored and is not a notification

#### Scenario: Message that starts with a number

- **WHEN** a terminal emits `OSC 9;10 files changed` or `OSC 9;42`
- **THEN** the fallback parser recognizes it as a notification

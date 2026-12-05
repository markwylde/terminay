## MODIFIED Requirements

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

#### Scenario: Malformed progress is ignored

- **WHEN** a terminal emits `OSC 9;4;9` or `OSC 9;4;x`
- **THEN** it is neither progress nor a notification

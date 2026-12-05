## MODIFIED Requirements

### Requirement: Notifications and bell

The fallback parser SHALL recognize terminal `BEL`, `OSC 9;<message>` excluding ConEmu `OSC 9` subcommands, and `OSC 777;notify;<title>;<body>`. For `OSC 777`, the title SHALL end at the second semicolon and the body SHALL be the whole remainder after it, including every semicolon inside it; a notification with no remainder SHALL have no body. When no authoritative agent entry exists, these MAY set terminal attention for an unfocused terminal, and attention SHALL remain pending until that terminal is viewed or receives user input. For a journal-backed agent, provider events SHALL determine `waiting` and `blocked`; a bell or OSC notification SHALL NOT be an authoritative agent transition.

#### Scenario: Bell on an unfocused non-authoritative terminal

- **WHEN** an unfocused terminal with no authoritative agent entry rings a bell
- **THEN** sticky fallback attention is set until the terminal is viewed or receives user input

#### Scenario: OSC 777 notification

- **WHEN** a terminal emits `OSC 777;notify;<title>;<body>`
- **THEN** the fallback parser recognizes it as a notification

#### Scenario: OSC 777 body containing semicolons

- **WHEN** a terminal emits `OSC 777;notify;done;3 warnings;2 skipped`
- **THEN** the fallback parser recognizes a notification titled `done` with body `3 warnings;2 skipped`

#### Scenario: OSC 777 body beginning with a semicolon

- **WHEN** a terminal emits `OSC 777;notify;done;; 3 warnings`
- **THEN** the fallback parser recognizes a notification titled `done` with body `; 3 warnings`

#### Scenario: OSC 777 body ending with a semicolon

- **WHEN** a terminal emits `OSC 777;notify;done;3 warnings;`
- **THEN** the fallback parser recognizes a notification titled `done` with body `3 warnings;`

#### Scenario: OSC 777 notification without a body

- **WHEN** a terminal emits `OSC 777;notify;done`
- **THEN** the fallback parser recognizes a notification titled `done` with no body

#### Scenario: OSC 9 message notification

- **WHEN** a terminal emits `OSC 9;Build finished`
- **THEN** the fallback parser recognizes it as a notification

## ADDED Requirements

### Requirement: Recorded keyboard shortcuts fire on their exact keys

Where a command is available, its keyboard shortcut SHALL run it when the user
presses that key with exactly the modifiers the shortcut names. Each modifier
SHALL be matched on its own: on macOS Command satisfies `CmdOrCtrl` or `Meta`
and Control satisfies `Ctrl`; on Windows and Linux Control satisfies
`CmdOrCtrl` or `Ctrl` and the Windows or Super key satisfies `Meta`.

#### Scenario: Command and Control together on macOS

- **WHEN** a macOS user records ⌘⌃K for a command and later presses ⌘⌃K
- **THEN** the command runs and the keys do not reach the terminal

#### Scenario: Control and Meta together on Windows or Linux

- **WHEN** a Windows or Linux user records Ctrl+Meta+K for a command and later presses Ctrl+Meta+K
- **THEN** the command runs and the keys do not reach the terminal

#### Scenario: Any recorded combination

- **WHEN** a user records a shortcut from Command or Meta, Control, Alt or Shift held with a key, and later presses the same keys
- **THEN** the command runs

#### Scenario: A shortcut on the plus key

- **WHEN** a user records ⌘⌃+ on macOS, or Ctrl+Meta++ on Windows or Linux, and later presses the same keys
- **THEN** the command runs

#### Scenario: The secondary modifier alone

- **WHEN** a command is bound to `Ctrl+K` and a macOS user presses ⌃K, or it is bound to `Meta+K` and a Windows or Linux user presses Meta+K
- **THEN** the command runs, and it does not run on ⌘K (macOS) or Ctrl+K (Windows and Linux)

#### Scenario: An extra modifier is held

- **WHEN** a command is bound to `CmdOrCtrl+K` and the user presses ⌘⌃K on macOS or Ctrl+Meta+K on Windows or Linux, or a command is bound to ⌘⌃K and the user presses ⌘⌃⇧K
- **THEN** that command does not run

#### Scenario: A named modifier is missing

- **WHEN** a command is bound to ⌘⌃K and a macOS user presses ⌘K or ⌃K, or it is bound to Ctrl+Meta+K and a Windows or Linux user presses Ctrl+K or Meta+K
- **THEN** that command does not run

### Requirement: Command+Q stays reserved on macOS

On macOS, a shortcut that resolves to Command+Q alone SHALL be treated as
reserved however it is written, including `CmdOrCtrl+Q`, `Meta+Q` and
`CmdOrCtrl+Meta+Q`. A reserved shortcut SHALL NOT run a command from a key
press and SHALL NOT be given to a native menu item.

#### Scenario: Command+Q written with Meta

- **WHEN** a command is bound to `Meta+Q` and a macOS user presses ⌘Q
- **THEN** the command does not run and ⌘Q keeps its system meaning

#### Scenario: Command and Control with Q

- **WHEN** a command is bound to ⌘⌃Q on macOS and the user presses ⌘⌃Q
- **THEN** the command runs, because the shortcut is not Command+Q alone

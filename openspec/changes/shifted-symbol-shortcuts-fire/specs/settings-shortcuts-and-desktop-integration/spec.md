## ADDED Requirements

### Requirement: Shifted symbol shortcuts fire on their key position

A shortcut that names Shift and another modifier with a symbol or digit key
SHALL run its command when the user holds exactly its modifiers and presses
the key in that character's US-layout position, when that key reports its
US-layout shifted character. Other shortcuts SHALL match only on the reported
character. A command matching the reported character SHALL win over one
matching only the key position, except where a native menu claims the keys
first.

#### Scenario: Split horizontally in a web or remote client

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and the user presses ⌘⇧- on macOS, or Ctrl+Shift+- on Windows or Linux, in a web or remote client
- **THEN** the active terminal splits horizontally and the keys do not reach the terminal

#### Scenario: Split vertically in a web or remote client

- **WHEN** split vertically keeps its default `CmdOrCtrl+Shift+\` and the user presses ⌘⇧\ on macOS, or Ctrl+Shift+\ on Windows or Linux, in a web or remote client
- **THEN** the active terminal splits vertically and the keys do not reach the terminal

#### Scenario: A Desktop command without a native menu item

- **WHEN** save active tab is bound to `CmdOrCtrl+Shift+1` and a Desktop user presses ⌘⇧1 on macOS, or Ctrl+Shift+1 on Windows or Linux
- **THEN** the active tab is saved

#### Scenario: A shifted digit shortcut

- **WHEN** a command is bound to `CmdOrCtrl+Shift+1` and the user presses ⌘⇧1 on macOS, or Ctrl+Shift+1 on Windows or Linux
- **THEN** the command runs

#### Scenario: Shift not held

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and the user presses ⌘- on macOS, or Ctrl+- on Windows or Linux
- **THEN** split horizontally does not run

#### Scenario: An extra modifier is held

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and the user presses ⌘⌥⇧- or ⌘⌃⇧- on macOS, or Ctrl+Alt+Shift+- on Windows or Linux
- **THEN** split horizontally does not run

#### Scenario: A shortcut without Shift keeps matching on its character

- **WHEN** a command is bound to `CmdOrCtrl+;` and the user presses Command or Control with a key that reports a different character from the US `;` position
- **THEN** that command does not run

#### Scenario: A key that types another character on this layout

- **WHEN** split horizontally keeps its default `CmdOrCtrl+Shift+-` and a user with a German layout presses ⌘⇧ or Ctrl+Shift on the key in the US `-` position, which reports `?`
- **THEN** split horizontally does not run

#### Scenario: A bare Shift binding

- **WHEN** a command is bound to `Shift+/` and the user types `?`
- **THEN** that command does not run by key position and `?` is typed

#### Scenario: A shortcut recorded on the shifted character

- **WHEN** one command is bound to `CmdOrCtrl+Shift+_`, split horizontally keeps `CmdOrCtrl+Shift+-`, and the user presses ⌘⇧- on macOS or Ctrl+Shift+- on Windows or Linux in a web or remote client
- **THEN** the command bound to `CmdOrCtrl+Shift+_` runs and split horizontally does not

### Requirement: Desktop runs a shortcut once per press

When Desktop's window input handling runs a command for a keyboard shortcut,
it SHALL run it once per press and SHALL NOT run it again for key repeats
while the keys stay held.

#### Scenario: Holding the keys down in Desktop

- **WHEN** a Desktop user holds a command's shortcut down until the key repeats
- **THEN** the command runs once

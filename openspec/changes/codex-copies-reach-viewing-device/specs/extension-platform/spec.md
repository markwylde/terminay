## ADDED Requirements

### Requirement: A command default may set environment for its command alone

Since extension API 3.11, an applying terminal command default resolution MAY carry `commandEnvironment`, which alone, or with arguments or environment, makes the resolution apply. The same name and value rules as for command default environment SHALL apply, and a resolution that breaks them SHALL be treated as does not apply.

An integrated bash, zsh, fish or PowerShell SHALL give these variables to each run of the command, whether or not a first-argument exception leaves the arguments out, and SHALL leave the shell's own environment unchanged. A variable the shell already has SHALL keep the user's value. The shell SHALL read the names and values as data.

A terminal created for a launcher whose program is the command SHALL have the variables in its environment, without replacing a value it would already have.

#### Scenario: After the command exits

- **WHEN** a defaulted command with a command-only variable has exited in an integrated shell
- **THEN** the variable is not set in the shell

#### Scenario: The user's own value

- **WHEN** the shell already has the variable and the user runs the command
- **THEN** the command receives the user's value

#### Scenario: Launcher terminal

- **WHEN** a terminal is created for the Codex launcher while the Codex default applies
- **THEN** the Codex it starts receives `HC_TERMINAL_ID`

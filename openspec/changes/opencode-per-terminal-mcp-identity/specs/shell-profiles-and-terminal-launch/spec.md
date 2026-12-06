## ADDED Requirements

### Requirement: Integrated shells honour command default exceptions

When Terminay defines a command default's shell function in an integrated bash, zsh, fish or PowerShell, it SHALL pass the default's first-argument exceptions to the shell as data alongside its flags, in the same environment value, and the function SHALL run the command found on PATH without the default's flags when the user's first argument matches an exception as the extension platform defines. No exception SHALL be written into shell code. A shell that receives an exception it cannot read SHALL define no function for that command.

#### Scenario: Subcommand run in an integrated bash

- **WHEN** the `opencode` default applies with `--standalone` and the exception `serve`, and the user runs `opencode serve --port 4096` in an integrated bash
- **THEN** the command run is `opencode serve --port 4096`

#### Scenario: The TUI in an integrated zsh

- **WHEN** the same default applies and the user runs `opencode -c` in an integrated zsh
- **THEN** the command run is `opencode --standalone -c`

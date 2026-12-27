## ADDED Requirements

### Requirement: Integrated shells pass input to a defaulted command

A command default's shell function SHALL give the command the input the user's command line gives it, whether or not the default's flags apply. In PowerShell, text piped to the function SHALL reach the command, and a call that receives no pipeline input, including one that starts a pipeline, SHALL leave the command reading the terminal's input.

#### Scenario: Piped prompt in an integrated PowerShell

- **WHEN** the `codex` default applies and the user runs `Get-Content prompt.txt | codex exec -` in an integrated PowerShell
- **THEN** codex receives the lines of `prompt.txt` as its input

#### Scenario: Call outside a pipeline

- **WHEN** the `codex` default applies and the user runs `codex` with nothing piped to it in an integrated PowerShell
- **THEN** codex reads the terminal's input

#### Scenario: Piped input before an exception

- **WHEN** the `opencode` default has the exception `serve` and the user pipes text to `opencode serve` in an integrated PowerShell
- **THEN** opencode receives the text and none of the default's flags

#### Scenario: Empty pipeline

- **WHEN** the user pipes an empty collection to a defaulted command in an integrated PowerShell
- **THEN** the command receives end of input rather than the terminal's input

#### Scenario: Piped prompt in an integrated bash

- **WHEN** the `codex` default applies and the user runs `cat prompt.txt | codex exec -` in an integrated bash
- **THEN** codex receives the contents of `prompt.txt` as its input

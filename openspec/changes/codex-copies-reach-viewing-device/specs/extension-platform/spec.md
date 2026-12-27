## ADDED Requirements

### Requirement: A command default may set environment for its command alone

A command default MAY name environment variables to set only for its command. The integrated shell SHALL pass them to that command and SHALL leave the shell's own environment unchanged. A variable MAY take the terminal's session id as its value. The same name and value rules as for command default environment SHALL apply.

#### Scenario: After the command exits

- **WHEN** a defaulted command with a command-only variable has exited
- **THEN** the variable is not set in the shell

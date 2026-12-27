## ADDED Requirements

### Requirement: Codex copies reach the viewing device

When the Codex command default applies, it SHALL report the command-only environment `HC_TERMINAL_ID=terminay`, so that Codex sends its copies as OSC 52 even when it can also write the server's clipboard. It SHALL NOT set or remove `DISPLAY`, `SSH_TTY` or `SSH_CONNECTION`.

#### Scenario: Copy with a working server display

- **WHEN** a user selects text in `codex` started in an integrated shell whose server has a usable `DISPLAY`
- **THEN** Codex writes an OSC 52 clipboard sequence to the terminal

#### Scenario: Other programs

- **WHEN** a program other than `codex` is run in the same shell
- **THEN** it does not receive `HC_TERMINAL_ID` from Terminay

#### Scenario: Harness switched off

- **WHEN** the Codex harness is switched off
- **THEN** new terminals run `codex` without the variable

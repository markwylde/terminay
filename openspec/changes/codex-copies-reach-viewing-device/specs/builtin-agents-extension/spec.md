## ADDED Requirements

### Requirement: Codex copies reach the viewing device

When the Codex command default applies, `codex` run in an integrated shell SHALL receive `HC_TERMINAL_ID` naming its terminal session, so that Codex sends its copies as OSC 52 even when it can also write the server's clipboard. The default SHALL NOT set or remove `DISPLAY`, `SSH_TTY` or `SSH_CONNECTION`.

#### Scenario: Copy with a working server display

- **WHEN** a user selects text in `codex` started in a Terminay terminal whose server has a usable `DISPLAY`
- **THEN** Codex writes an OSC 52 clipboard sequence to the terminal

#### Scenario: Other programs

- **WHEN** a program other than `codex` is run in the same shell
- **THEN** it does not receive `HC_TERMINAL_ID` from Terminay

## ADDED Requirements

### Requirement: Codex copies reach the viewing device

The built-in agents extension's `codex` command default SHALL apply when the installed Codex's `--help` lists `--no-daemon`, and SHALL then report that argument and the command environment `HC_TERMINAL_ID=terminay`, so that Codex sends its copies as OSC 52 even when it can also write the server's clipboard. It SHALL report no other variable.

#### Scenario: Codex supports the default

- **WHEN** `codex --help` lists `--no-daemon`
- **THEN** the default reports `--no-daemon` and `HC_TERMINAL_ID=terminay`

#### Scenario: Harness switched off

- **WHEN** the Codex harness is switched off
- **THEN** Terminay gives `codex` neither

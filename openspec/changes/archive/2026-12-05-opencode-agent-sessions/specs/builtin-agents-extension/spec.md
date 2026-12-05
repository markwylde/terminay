## ADDED Requirements

### Requirement: Terminal program status reaches the library

For each library instance it runs, the extension SHALL subscribe to terminal program status. It SHALL attach each terminal to that instance with the terminal's opaque id and shell pid, pass each payload through the library's OSC hint for code 7501, and close the library's terminal handle on the terminal's close notice. It SHALL dispose the subscription when it stops the instance. The extension SHALL NOT interpret the payloads itself, and SHALL pass `OPENCODE_DB` to the library when the server sets it.

#### Scenario: OpenCode session bound to its terminal

- **WHEN** a terminal running OpenCode reports a working session
- **THEN** the library reports that session with the OpenCode TUI's pid and the extension publishes it, so the host binds it to that terminal by process ancestry

#### Scenario: Harness switched on later

- **WHEN** OpenCode is switched on while a terminal has already reported a working session
- **THEN** the new library instance receives that terminal's replayed records and the session is published

#### Scenario: Terminal closed

- **WHEN** a terminal's close notice arrives
- **THEN** the library's handle for that terminal is closed

## MODIFIED Requirements

### Requirement: Supported harnesses

The extension SHALL declare one session source with six harnesses. Each harness SHALL map to exactly one library provider:

| Harness | Library provider |
|---|---|
| Claude Code | `claude-code` |
| Codex | `codex-cli` |
| Grok | `grok-build` |
| oh-my-pi | `oh-my-pi` |
| Antigravity | `antigravity-cli` |
| OpenCode | `opencode` |

The library SHALL be started with only the providers whose harness is switched on. A change to the enabled set SHALL stop the library, restart it with the new provider set, and publish a reset of the live sessions. A session for a provider the extension does not map SHALL NOT be published.

#### Scenario: Only enabled harnesses run

- **WHEN** Grok is switched off
- **THEN** the library runs without the Grok provider and no Grok session is published

#### Scenario: Harness switched back on

- **WHEN** Grok is switched back on
- **THEN** the library restarts with the Grok provider and live Grok sessions are published in a reset

#### Scenario: Antigravity session observed

- **WHEN** the Antigravity harness is switched on and `agy` runs in a Terminay terminal
- **THEN** the library reports the session through its `antigravity-cli` provider and the extension publishes it under the Antigravity harness

#### Scenario: OpenCode session observed

- **WHEN** the OpenCode harness is switched on and `opencode` runs a turn in a Terminay terminal
- **THEN** the library reports the session through its `opencode` provider and the extension publishes it under the OpenCode harness

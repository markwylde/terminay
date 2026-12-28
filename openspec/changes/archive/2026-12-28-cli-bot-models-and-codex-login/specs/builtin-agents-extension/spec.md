## ADDED Requirements

### Requirement: Built-in bot models come from the installed CLI

The server SHALL ask the installed Codex or Claude Code CLI for up to 64 unique selectable models and their labels, without starting a conversation, using the host account or waking a bot. The picker SHALL show Default once. New selections and background models SHALL use the same discovery rules. If discovery fails, the user SHALL still be able to keep the saved model or choose Default. Custom Provider models SHALL come from that provider.

#### Scenario: Codex changes its catalog

- **WHEN** Codex lists a new visible model alongside a hidden model
- **THEN** the picker offers the visible model and the server accepts its ID and refuses the hidden ID

#### Scenario: Claude reports its choices

- **WHEN** Claude Code reports Default and two selectable model aliases
- **THEN** the picker shows Default once and both aliases with their CLI labels

#### Scenario: Discovery fails

- **WHEN** the CLI times out or the image is unavailable
- **THEN** the user can still choose Default or keep an existing selection while changing another setting

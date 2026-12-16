## ADDED Requirements

### Requirement: Claude Code work executions offer the Artifact tool by default

A Claude Code work execution SHALL start with `CLAUDE_CODE_ARTIFACT=1` in its environment, so Claude Code offers its Artifact tool in the non-interactive launch. The value SHALL be a default under the bot's own configuration, never one of Terminay's pinned launch settings. A remember execution SHALL NOT receive it.

#### Scenario: A bot is asked to make an artifact

- **WHEN** a Claude Code bot signed in to an account that supports artifacts starts a work execution
- **THEN** the execution's tools include Claude Code's Artifact tool

#### Scenario: The bot's settings turn artifacts off

- **WHEN** the bot's `~/.claude/settings.json` sets `env.CLAUDE_CODE_ARTIFACT` to `0`
- **THEN** the bot's setting holds, because Terminay's `--settings` does not pin the variable

#### Scenario: Remember and Codex launches

- **WHEN** a remember execution, or a Codex execution, starts
- **THEN** its environment has no `CLAUDE_CODE_ARTIFACT`

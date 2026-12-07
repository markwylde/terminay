## Context

Claude Code runs `-p` launches without its Artifact tool unless `CLAUDE_CODE_ARTIFACT=1` is set. Terminay passes a work launch two kinds of environment: the process environment, and the `env` of its `--settings`, which is pinned over the bot's own settings files (ADR-0172).

## Goals / Non-Goals

**Goals:** offer the Artifact tool to Claude Code work executions.

**Non-Goals:** a per-bot switch in the UI; changing remember executions, which keep every tool off (ADR-0152); Codex.

## Decisions

1. **The process environment, not `--settings`.** The issue suggested the pinned settings. Pinning would stop a bot from turning artifacts off in its own `settings.json`. Claude Code applies a settings file's `env` over the process environment, so a value set only in the process environment is a default the bot can override. It crosses no boundary: the value is public, never a secret, and set by the server-owned launcher.
2. **Lowest precedence in the launch environment.** `nativeDefaultEnvironment(driver, purpose)` is spread first, under the agent's declared launch environment, the launch hook's environment, session values and credentials, so any of those can replace it.

## Risks / Trade-offs

- A later Claude Code may rename or drop the variable → the default is then a no-op, and nothing else depends on it.

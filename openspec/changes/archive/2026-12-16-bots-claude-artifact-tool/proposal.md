## Why

Bots running Claude Code say they cannot create Claude artifacts, though the same account can in an interactive `claude` session (issue #107). Claude Code leaves its Artifact tool out of a non-interactive `claude -p` launch unless `CLAUDE_CODE_ARTIFACT=1` is set, and Terminay launches every bot that way.

## What Changes

- A Claude Code work execution starts with `CLAUDE_CODE_ARTIFACT=1` in its environment, so the Artifact tool is offered.
- It is a default, not a pinned setting: the bot's own `settings.json` can still turn it off.
- A remember execution is unchanged: every tool stays off.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-cli-runtime`: Claude Code work executions offer the Artifact tool by default.

## Impact

- `packages/server-core/src/botService/native.ts`: `nativeDefaultEnvironment`.
- `packages/server-core/src/botService/agentProcess.ts`: the launch environment starts from it.
- Tests: `bot-native.test.mjs`, `bot-process.test.mjs`.

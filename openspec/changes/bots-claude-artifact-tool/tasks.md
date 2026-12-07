## 1. Launch environment

- [x] 1.1 `native.ts`: `nativeDefaultEnvironment(driver, purpose)` returns `CLAUDE_CODE_ARTIFACT=1` for a Claude Code work launch only. Verify: `bot-native.test.mjs` covers work, remember and Codex.
- [x] 1.2 `agentProcess.ts`: the process environment starts from it, under every other value, and it never enters `--settings`. Verify: `bot-process.test.mjs` asserts the work and remember environments and the pinned settings.

## 2. Verification

- [x] 2.1 `openspec validate bots-claude-artifact-tool`, biome, and the server-core bot tests pass.

## 1. Reproduce

- [x] 1.1 Add unit tests in `packages/server-core/test/bot-native.test.mjs`: a Claude work launch has no `--strict-mcp-config`, `--setting-sources` or `--bare` for either sign-in, and passes Terminay's servers in `--mcp-config`; a remember launch keeps the full lockdown; a Codex launch has nothing that skips `config.toml`. Verified: the work-launch test fails on unchanged code.

## 2. Launch

- [x] 2.1 In `nativeArguments`, pass `--setting-sources ""`, `--strict-mcp-config` and `--bare` (with an API key) only for a remember execution. Verified: the tests from 1.1 pass.
- [x] 2.2 Give `nativeArguments` the pinned launch environment and native memory location, and have a Claude work launch pass them as `--settings` (env, `autoMemoryEnabled`, `autoMemoryDirectory`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY`); a remember launch passes no `--settings`. Pass the agent's `launchEnvironment`, `TERMINAY_CREDENTIAL_VARIABLES` and `nativeMemory.directory` from `agentProcess.ts`, never a secret. Verified: a unit test asserts the `--settings` JSON, and that a session token or credential value never appears in argv.
- [x] 2.3 In `launchLoadsNativeMemory`, stop treating an API-key Claude Code launch as one with memory off; update its doc comment and the `nativeApiKeyLaunch` comment, and say at the `agentProcess.ts` call that the API-key flag now matters only to remember launches. Verified: the native memory unit test asserts an API-key launch loads native memory.
- [x] 2.4 Update tests that assert the old behaviour: the native memory and remember tests in `bot-native.test.mjs`, and `bot-memory-index-context.test.mjs` "an API-key launch (--bare) carries the bounded index". Verified: `npm test -w @terminay/server-core` passes.

## 3. In-image gates

- [x] 3.1 Make `extensions/builtin-agents/test/bots/native-gate.mjs` mirror the work launch: no `--bare`, no `--strict-mcp-config`, the pinned `--settings`; add a user-scope server and a clashing `terminay_bot` to `~/.claude.json` and assert the init event lists the user server and Terminay's `terminay_bot`. Verified: `npm run test:bots:mcp-real` passes every native gate in a freshly built bot image (Claude Code 2.1.312). The gate sets `ENABLE_TOOL_SEARCH=false` because its fake model cannot drive ToolSearch.
- [x] 3.2 Make `extensions/builtin-agents/test/bots/claude-login.mjs` check API-key sign-in both as a work launch (no `--bare`) and as a remember launch (`--bare`), keeping the key-over-saved-login check. Verified: "saved login, API key and setup token selection passed" in the same run.
- [x] 3.3 Confirm the host-side agent chat launch is unchanged. Verified: `git diff origin/main -- extensions/builtin-agents/src` is empty and `chat-providers.test.mjs` passes.

## 4. Real CLI

- [x] 4.1 Run the local `claude` with the new work flags in an isolated `HOME` configuring a user-scope server, a clashing `terminay_bot`, a settings `env` that replaces the shell prefix, and settings that turn auto-memory off. Verified: the init event lists the user server and Terminay's `terminay_bot`, the prefix wraps every MCP and hook launch, and `MEMORY.md` reaches a fake model endpoint.

## 5. Validate

- [x] 5.1 Run `openspec validate bot-sessions-load-container-config`, `openspec validate --all`, lint and typecheck. Verified: the change is valid and the other checks pass, apart from failures already on `main`.

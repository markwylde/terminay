## Why

The "Bot MCP real-container ownership" CI job intermittently fails on pull requests that do not touch it. The native-gate Codex check SIGKILLs a `codex exec` process that has already printed its `turn.completed` marker and the expected answer, because the process had not exited within a hard 30 s budget on a loaded runner. The check then reports an opaque `AssertionError ... null !== 0` at `checkCodex`, which reads like a real conformance failure and blocks the merge.

## What Changes

- The native CLI conformance checks treat the driver's completed turn as their evidence, not a clean process exit within a fixed budget. Once the terminal marker has been observed, the check allows a bounded grace for the process to exit and accepts the turn even if the process must then be killed.
- The turn backstop stays at the original 30 s, now the absolute cap on one check, and a genuine overrun before the turn completes fails with a message that names the timeout instead of a bare `null !== 0`.
- The shared wait is extracted into one helper used by both the Claude Code and Codex checks, so the policy is implemented and tested once.
- A host-runnable unit test covers the helper with fast-exiting, settled-then-hung, never-completing, and rejection-mode fake children.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `builtin-agents-extension`: the "Native bot drivers have executable compatibility evidence" requirement now states that a check's evidence is the driver's completed turn, that a bounded grace follows the terminal marker before the process is killed, and that an overrun before completion fails with a clear timeout message.

## Impact

- `extensions/builtin-agents/test/bots/native-gate.mjs` — the Claude Code and Codex checks use the new wait.
- `extensions/builtin-agents/test/bots/native-cli-exit.mjs` — new helper module.
- `extensions/builtin-agents/test/native-cli-exit.test.mjs` — new host-runnable unit test.
- `extensions/builtin-agents/test/bot-conformance.test.mjs` and `scripts/run-bot-mcp-real-tests.mjs` — the two runners of the gate; their outer per-agent bounds constrain the new budgets and are unchanged.
- No product code, no runtime behaviour, no protocol, and no security boundary changes. The conformance checks keep running the real pinned CLIs in the bot image (ADR-0096); only the host unit test uses fakes.

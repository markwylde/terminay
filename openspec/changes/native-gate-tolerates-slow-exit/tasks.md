## 1. Reproduce

- [x] 1.1 Add a slow-exiting fake `codex` (prints `turn.completed` and the proof, then hangs) on `PATH`, and run the unchanged `native-gate.mjs codex` on the host with `HOME=/home/bot` (the gate asserts it); capture the `null !== 0` failure at `checkCodex`. Verified by the recorded command and failing output.
- [x] 1.2 Measure where the real pinned Codex actually stalls: run it with the loopback fake model and a deliberately non-exiting MCP server, and record the time from `turn.completed` to process exit. Verified by the recorded measurement.

## 2. Implement the wait

- [x] 2.1 Add `extensions/builtin-agents/test/bots/native-cli-exit.mjs` exporting `waitForNativeCliExit` (bounded wait with `timeoutMs`/`graceMs` parameters, `settle()`, a named timeout result, process-group kill) and the pure classifiers `nativeCliExitFailure` and `nativeCliRejectionFailure`. Verified by `extensions/builtin-agents/test/native-cli-exit.test.mjs`.
- [x] 2.2 Use the helper in `checkCodex` and `checkClaudeLaunch`: read Codex stdout line by line, settle on the terminal marker, grace then kill, accept a settled turn, and fail a pre-completion overrun with a named timeout. Spawn both CLIs `detached` so the helper kills the process group. Verified by the unit test and the slow-exiting fake run passing.
- [x] 2.3 Require the authentication-rejection checks to exit non-zero on their own (no settle). Verified by the unit tests' rejection cases.

## 3. Tests

- [x] 3.1 Add `extensions/builtin-agents/test/native-cli-exit.test.mjs` covering: a clean exit within the budget; a clean exit 0 within the grace after settling; a settled-then-hung child (accepted); a never-completing child (clear timeout); a self-exit non-zero after settling (failed); a rejection check killed (fails, names the timeout); a rejection check that exits non-zero on its own (passes); a rejection check that exits 0 (fails). Verified by `npm test --workspace terminay-builtin-agents`.
- [x] 3.2 Re-run the slow-exiting fake against the gate and confirm every Codex phase passes. Verified by the gate exiting 0.

## 4. Local verification

- [x] 4.1 Confirm the gate accepts a slow-exiting CLI: the fixed `native-gate.mjs codex` exits 0 against the slow-exiting fake, where the unchanged gate failed with `null !== 0`. Verified by the recorded before/after output.
- [x] 4.2 Run the repository lint on the changed files. Verified by `biome lint` exiting 0.
- [x] 4.3 Keep the delta coherent with `openspec/specs/builtin-agents-extension/spec.md`. Verified by `openspec validate native-gate-tolerates-slow-exit --type change`.

## Context

The built-in agents extension proves each pinned native CLI in the bot image through `extensions/builtin-agents/test/bots/native-gate.mjs`, run inside the real bot container by `npm run test:bots:mcp-real` and, opt-in, by `extensions/builtin-agents/test/bot-conformance.test.mjs`. Both drive `/tmp/bots/run.mjs <agent>` and give one agent run about 200–240 seconds in total (`scripts/run-bot-mcp-real-tests.mjs` bounds each `docker run` at 240 s; `bot-conformance.test.mjs` sets a 240 s test timeout and a 200 s exec timeout).

The Codex and Claude Code checks each spawn the pinned CLI, read its streamed output, then wait for the process to exit under a hard `setTimeout(() => child.kill('SIGKILL'), 30000)` and assert `code === 0`.

Codex finishes its turn (prints `turn.completed` and the conformance proof) and then exits. On a loaded runner the process can remain alive well past 30 s after its turn — issue #967 observed this on PR #965, a UI-only change — so the timer killed it and `assert.equal(code, 0)` failed as `null !== 0`. A direct measurement with the real pinned Codex and a deliberately non-exiting MCP server shows the process still exits about 165 ms after `turn.completed` in an idle environment, so the overrun is the CLI's own shutdown under load rather than the MCP server alone. The check must not depend on the cause.

ADR-0096 requires executable conformance evidence from the real pinned CLIs and states that a successful process exit alone is insufficient evidence. This change is coherent with that: it keeps the real CLIs and the turn/proof assertions, and stops treating a slow shutdown as a failure.

## Goals / Non-Goals

**Goals:**

- A completed, proven turn passes even when the CLI's process shutdown overruns the exit budget.
- A genuine failure — no turn, or a self-exit with a non-zero status — still fails.
- A timeout is reported as a clear message naming the timeout, not a bare `null !== 0`.
- The policy lives in one tested place, shared by both checks, and each check still fits the outer runner's time bound.

**Non-Goals:**

- Changing the product runtime, the drivers, or the pinned CLI versions.
- Replacing the real CLIs in the bot image with fakes. Only the host unit test uses fakes.
- Retrying the job or masking a check that never produced a turn.

## Decisions

**Success is the completed turn, not the process exit.** The check observes the driver's terminal marker (`turn.completed` for Codex, a non-error `result` for Claude Code), then allows a bounded grace for the process to exit. If it exits within the grace, its exit status is checked as before; if it does not, the check kills it and accepts the turn. Rationale: the terminal marker plus the existing proof assertions (proof file, request authorisation, permission count) are the real evidence; shutdown time is environment-dependent. Alternative rejected: only raise the 30 s budget — it moves the threshold without removing the conflation of a slow shutdown with a failure.

**Two bounded budgets, both parameters of the helper.** `timeoutMs` is the absolute cap on one check — it kills the process whether or not the turn settled — and `graceMs` is the short exit grace allowed once the marker is seen, bounded by what is left of `timeoutMs`. The check reports a named timeout when it kills before the marker. `timeoutMs` stays at the original 30 s: Claude Code runs four checks and Codex three, and `run.mjs`'s login checks run first, so the gate's checks must not grow the outer per-agent bound (a 200 s `docker exec`, a 240 s `docker run`). The helper takes both budgets as parameters so the host unit test can drive them in milliseconds.

**One shared helper, `waitForNativeCliExit`.** It returns `{ code, signal, timedOut, settled, message }` and exposes `settle()`; two pure classifiers, `nativeCliExitFailure` and `nativeCliRejectionFailure`, map the result to a failure message or `null` for an ordinary check and an authentication-rejection check. Both checks use them. Rationale: the two checks had the identical buggy pattern; one tested implementation removes the duplication.

**Kill the CLI's process group.** The pinned CLIs start the MCP server as a child. The checks spawn the CLI `detached` so it leads its own process group, and the helper kills that group (`process.kill(-pid, 'SIGKILL')`), falling back to `child.kill`. Rationale: a plain `child.kill` leaves the MCP server running between the sequential checks in one container.

**A self-exit with a non-zero status still fails.** Only a process the check itself killed after the terminal marker is accepted. The authentication-rejection check does not settle: it requires the CLI to exit non-zero on its own, so a hung or killed process fails that check rather than passing on `null !== 0`. Rationale: preserves crash detection and keeps the rejection path meaningful.

**Codex is read line by line.** `checkCodex` currently buffers stdout and parses it after `close`; settling on `turn.completed` requires reading lines as they arrive, so it uses the same `readline` loop the Claude Code check already uses.

No security or architectural boundary is crossed: this is test-harness policy. The checks keep running the real CLIs inside the bot container as `bot` in `/home/bot`; credentials, redaction and the proof-file assertions are unchanged.

## Risks / Trade-offs

- [Accepting a killed process could hide a late crash] → Only a process the check itself killed after the terminal marker is accepted; a self-exit with a non-zero status fails, and the authentication-rejection case never settles.
- [The gate's checks could exceed the outer runner bound] → `timeoutMs` is the absolute per-check cap and stays at 30 s, so the gate's worst case is unchanged (four checks, 120 s); the login checks and the outer bounds are unchanged, and a run that still overruns fails on the outer bound.
- [Killing the process group could reach the runner if the child is not detached] → The checks spawn `detached: true`; the helper kills `-pid` and falls back to `child.kill`, and the host unit test spawns detached too.
- [The exact source of the real stall is not fully shown] → A direct measurement with the real pinned Codex and a non-exiting MCP server shows a fast exit (≈165 ms after `turn.completed`), so the overrun is the CLI's own shutdown under load; the fix accepts a settled turn whatever keeps the process alive, so it does not depend on the cause.

## Migration Plan

None; this is test-only and takes effect with the change.

## Open Questions

None.

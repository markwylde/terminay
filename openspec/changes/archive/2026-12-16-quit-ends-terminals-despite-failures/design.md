## Context

Two places stop at the first failure on the **Quit and End Terminals** path.

- **Server.** `endAllTerminalSessions` in `packages/server-core/src/composition.ts` runs, in order: wait for start, unsubscribe held-session release, dispose live terminal panels, `terminal.shutdown()`, `sessionHolder.endAll()`, `workspace.discardStaleTerminalState()`. If `terminal.shutdown()` rejects, the holder is never told to end its shells. The server's later `shutdown()` then runs `terminal.shutdown({ detach: true })` and `sessionHolder.detach()`, which deliberately leave held shells running for the next server.
- **Desktop.** The inline `shutdown` closure in `electron/main.ts` awaits `endAllTerminalSessions()`, then `mcpHost.forgetSaved()`, then `Promise.all` of the three stops, all in one `try`. A rejection from the end, or from `forgetSaved` (an `rmSync`), jumps to the `catch`, which records `local-server.failed` and rethrows. The graceful quit handler swallows the error and quits. `Promise.all` also rejects on the first stop failure while the other stops are still running, so diagnostics and logs can close under them.

The boundaries this touches are the terminal-session boundary and the MCP capability boundary. Capabilities saved for held terminals let an agent act on those terminals after the next start; the person's choice to end terminals revokes that reach. The closure lives inside `main.ts`, which a test cannot import, so the existing coverage (`scripts/app-quit-plan.test.mjs`) checks source text.

## Goals / Non-Goals

**Goals:**
- When the person ends terminals, the holder ends its shells and saved capabilities are forgotten, even if an earlier step fails.
- Every stop is attempted and finishes before diagnostics and logs close.
- Failures stay visible: `local-server.failed` is recorded for each, and diagnostics close as not clean.
- Both sequences are testable without Electron or a real holder.

**Non-Goals:**
- Retrying a failed step, or keeping Terminay open after a failure.
- Changing the keep-terminals path beyond the same attempt-every-stop guarantee.

## Decisions

1. **Server: `endAllTerminalSessions` attempts every step, like `shutdown()`.** Reuse the same pattern: each step in its own `try`, failures collected, and raised after the last step (the single failure itself, or an `AggregateError` when there are several). Order is unchanged, so the holder still ends after the terminal service has had its chance to publish exits. Alternative: only guard `terminal.shutdown()` — rejected, because `endAll()` failing would equally skip discarding stale state.
2. **Desktop: move the sequence into `electron/desktopShutdown.ts` as `runDesktopShutdown(services)`.** Services are narrow structural types (diagnostics, MCP host, remote exposure, terminal authority, the end-terminals choice, and a `closeLast` callback for process hooks and the performance log). Alternative: keep it inline and test source text — rejected, because text cannot show steps run after a rejection.
3. **Desktop: attempt every step, then report.** `stopPersisting`, the end, `forgetSaved`, and the stops each run under their own guard; the stops run together under `Promise.allSettled` so all finish before `closeLast` and `diagnostics.close`. Each failure is recorded as its own `local-server.failed` event, with an `AggregateError` from the server recorded once per cause; a record that itself fails is skipped so it cannot hide the rest. `closeLast` and `diagnostics.close` are attempted too, so a log that will not close does not keep diagnostics open. If any step failed, diagnostics close as not clean and the first failure is rethrown to the graceful quit handler, which logs it and quits as before. `forgetSaved` runs after a failed end because the person chose to end terminals: their capabilities must not outlive the quit even if a shell did. Alternative: log and swallow — rejected, because diagnostics would claim a clean stop.

## Risks / Trade-offs

- [A shell the holder cannot end keeps running after quit] → The failure is recorded; with saved capabilities forgotten no agent regains reach to it, and the next start shows what the holder still holds.
- [Several `local-server.failed` records for one quit] → Each names its own cause; that is more useful than only the first.

## Migration Plan

None. No persisted state or protocol changes.

## Open Questions

None.

## Context

`createGracefulQuitHandler` (`electron/gracefulQuit.ts`) turns Electron's synchronous `before-quit` into one async shutdown: the first event is prevented and starts `runDesktopShutdown`; every event while it is pending is prevented and ignored; when it settles the handler marks cleanup complete and calls `app.quit()`, which this time passes through. `runDesktopShutdown` already attempts every step despite failures (change `quit-ends-terminals-despite-failures`), but a step that never settles — `mcpHost.stop()`, a holder RPC inside `endAllTerminalSessions`, `remoteExposure.shutdown()` — keeps the whole promise pending, so the quit never completes.

This sits on the Electron main-process boundary only; no renderer, preload, server or holder contract changes.

## Goals / Non-Goals

**Goals:**
- Bound the time a quit can be held by graceful shutdown.
- Let a quit after the deadline through.
- Never call the final quit twice.

**Non-Goals:**
- Per-step timeouts inside `runDesktopShutdown`, or cancelling the pending steps. They keep running until the process exits.
- Making a hung step finish; that is a separate bug wherever it occurs.
- Changing the quit confirmation flow in `main.ts`.

## Decisions

- **Race in the handler, not in `runDesktopShutdown`.** The handler owns the "hold the quit" decision, so it owns the bound. `runDesktopShutdown` stays a pure ordered sequence with complete failure recording. Alternative — per-step timeouts — was rejected: it multiplies timers, needs a budget split, and still needs an overall cap.
- **Deadline 15 s, as an option (`deadlineMs`) with that default.** The issue suggests about 10 s, but a healthy Quit and End Terminals runs kill grace periods in sequence — terminal service 2 s, session holder 2 s (`sessionHolder/holder.ts`), then server desktop 5 s (`serverDesktop/holder.ts`) — about 9 s before RPC time. 15 s leaves headroom so a healthy End quit is never cut short, while still bounding a hang. The option exists so tests can use milliseconds.
- **At the deadline, run one synchronous abandon hook before quitting.** `runDesktopShutdown` calls `mcpHost.stopPersisting()` first and `forgetSaved()` only after `endAllTerminalSessions()`. If ending terminals hangs, the saved capability copy would survive the quit and be restored on the next start for shells the person chose to end — crossing the MCP capability boundary (ADR-0100) and the sibling contract that capabilities never outlive an End quit. `desktopShutdown.ts` exports `abandonDesktopShutdown(services)` which, when `endTerminals` is true, calls `mcpHost.stopPersisting()` (the hang may precede it, and a capability change during teardown would otherwise write the copy back) and then `mcpHost.forgetSaved()`; the handler takes it as `onDeadline`, runs it guarded, then quits. Alternative — reordering `forgetSaved` before ending terminals — was rejected because it changes the in-flight sibling change's specified order.
- **Overrun is reported through `onShutdownError`** with an error naming the deadline, so `main.ts` logs it with the existing `[shutdown] graceful cleanup failed` line. Diagnostics may already be closing or hung, so the handler does not write to them.
- **The final quit is guarded.** A throw from `app.quit()` (for example the updater's `finishQuit`) is reported, never thrown out of the timer callback.
- **Finish once.** The first of {shutdown settled, deadline fired} sets `cleanupComplete`, clears the timer and calls `app.quit()`; the other is a no-op except that a late rejection is still passed to `onShutdownError`. The timer is `unref`'d so it can never keep the process alive on its own. Timer functions are injectable (`timers`) so tests can assert the timer is cleared.
- **The default is an exported constant** (`GRACEFUL_QUIT_DEADLINE_MS = 15_000`); `main.ts` relies on the default.
- **Restart to update still installs at the deadline.** The final quit goes through `appUpdater.finishQuit`, as now; installing while a hung step is abandoned is preferable to never installing.
- **Repeat quits within the deadline still coalesce.** Keeping them prevented preserves the existing contract that one quit runs one shutdown; the deadline bounds the wait to 15 s.

## Risks / Trade-offs

- [Quitting while "end terminals" is still running can leave shells alive in the holder] → Accepted: the holder outlives the server by design (ADR-0035), and an app that cannot quit is worse. Saved MCP capabilities are still forgotten, so those shells regain no MCP reach on the next start. The overrun is logged.
- [The deadline starts at graceful shutdown, not at the first Cmd+Q] → The confirmation dialog waits on the person, not on a step, so it is not bounded.
- [A step that fails after the deadline is usually not logged, because the process exits first] → The spec promises the log only while Desktop is still running.
- [Diagnostics may not record the stop if their close was the hung step] → The overrun is logged to the console via `onShutdownError`.
- [A healthy shutdown slower than 15 s is cut short] → 15 s is above the sum of the sequential kill grace periods (about 9 s).

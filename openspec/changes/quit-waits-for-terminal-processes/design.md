## Context

node-pty starts one thread per terminal on Linux and macOS. The thread waits for the shell with `waitpid`, then queues a callback to the Node main thread. If the callback runs while Node can no longer call JavaScript, `cb.Call` throws `Napi::Error` out of a native callback and `std::terminate` aborts the process.

Reproduced on unchanged code:

| Case | Aborts |
| --- | --- |
| Minimal Electron app, shell killed during the last `exit` handler, image's own Electron and node-pty | 9 of 20 |
| Same app, exit delivered before the quit | 0 of 3 |
| Real Desktop, shell killed 0 to 177 ms after `exit` | 1 of 60 |
| Real Desktop, shell killed 2 to 13 ms after `exit` | 1 of 72 |
| Real Desktop, nothing killed, the process list written at `exit` | 1 of 88 |

Every abort printed `terminate called after throwing an instance of 'Napi::Error'`. In every real quit the terminal's shell was still running when Node's `exit` event fired.

`TerminalService.shutdown` sends SIGTERM and calls `finish` at once, which disposes the adapter. Nothing after that waits for the process.

The standalone server is not affected: it leaves through `process.exit`, which does not run queued native callbacks. A plain Node process with an exit queued at `process.exit` did not abort in 5 of 5 runs.

## Goals / Non-Goals

**Goals:**
- No terminal process Desktop started is still running, or has an undelivered exit, when Desktop's Node environment is torn down.
- The quit stays well inside its 15 second deadline.

**Non-Goals:**
- Changing node-pty. macOS uses its prebuilt binary, so a source patch would not reach every platform.
- The standalone server's exit, and terminals kept by the session holder.
- Refusing reconnects during shutdown. They play no part in the abort.
- A quit abandoned at its 15 second deadline. It is already recorded as an overrun, and it cannot wait for anything.

## Decisions

- **Wait at the PTY factory, not in `TerminalService`.** The factory sees every process it started. The service forgets a session once it reports it ended, so waiting there would miss a terminal closed just before the quit. Rejected: an `exited` promise awaited by `TerminalService.shutdown`, for that reason; it would also hold a standalone server's stop for no benefit.
- **Track the exit apart from the adapter's own listeners.** `dispose` removes the listeners a terminal uses. The tracking listener stays until node-pty reports the exit, which is the moment the native callback has run.
- **`endAll` hangs up, then kills.** Shutdown has already sent SIGTERM. SIGHUP is what a shell gets today when Desktop's exit closes its terminal, and interactive shells honour it and pass it to their jobs. After one second SIGKILL follows, and after one more the wait gives up, so an unkillable process cannot hold the quit. On Windows node-pty queues a signalled `kill` until the terminal's first output and then throws where nothing catches it, and closing a console twice is not safe. So the adapter drops the signal there and passes on only the first `kill`, whether a terminal or `endAll` asked for it.
- **Desktop waits last, and whatever failed.** `ServerTerminalAuthority.shutdown` ends the processes after the composition has shut down, even when that failed, because the abort does not depend on a clean stop. Its own failure rethrows as before. This stays inside the server and process boundary: no renderer or client can trigger or observe it.
- **`endAll` never rejects.** `createNodePtyFactory` returns `endAll(options?: { killAfterMs?: number; giveUpAfterMs?: number }): Promise<void>` beside `spawn`. It listens for exits before it signals anything, ignores a `kill` that throws, clears its timers when the last process ends, and resolves at once with nothing running. So it cannot hide a failed composition shutdown.
- **Only Desktop's own factory.** With a session holder, or an injected terminal service, Desktop has no factory and there is nothing to wait for.

## Risks / Trade-offs

- [A quit takes longer when a shell ignores SIGHUP] → One second, then it is killed. A shell that honours it ends in milliseconds.
- [Two seconds are added after a slow server shutdown, and the deadline is 15] → The wait only lasts for a process that ignores SIGHUP, and the deadline still releases the quit.
- [A shell's cleanup on SIGTERM is cut short by SIGHUP] → The same as today, where the hang-up follows as soon as Desktop exits.
- [A process in uninterruptible sleep outlives the wait] → The abort stays possible for it, as today, but the quit is not held.

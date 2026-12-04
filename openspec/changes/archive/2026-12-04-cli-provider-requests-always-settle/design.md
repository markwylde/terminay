## Context

`runCli` in `packages/server-core/src/aiService/cliProvider.ts` spawns a provider CLI with piped stdio and settles its promise only from the child's `close` event. Node emits `close` after the process has exited **and** every stdio stream has ended. A stream ends only when every process holding the write end of the pipe has closed it.

`terminate()` (timeout, cancellation, oversized output) sends SIGTERM and then SIGKILL to the direct child only. A helper the CLI spawned with inherited stdio survives, keeps the pipes open, and `close` never fires. The request then never settles: the caller waits forever, the abort listener stays attached, and the stream handles stay referenced. Reproduced on `main` (`22c36a07`) by `test/provider-cli.test.mjs` "… helper still holds the CLI pipes".

The boundary involved is the server's provider-process boundary from the "Bounded provider process execution" requirement: provider CLIs run on the server, and the adapter owns their lifetime. No client, protocol or credential boundary changes.

## Goals / Non-Goals

**Goals:**
- Every `runCli` call settles within a bounded time once the CLI process has exited, whatever its descendants do.
- Settling releases the server's ends of the CLI's stdio pipes.
- Timeout, cancellation, oversize and exit-status outcomes keep their current typed errors and precedence.

**Non-Goals:**
- Killing the CLI's descendants. Process-tree termination is platform-specific (process groups on POSIX, job objects on Windows) and a helper can leave its group; it is not needed to settle the request.
- Changing the timeout, force-kill delay or output cap values.

## Decisions

1. **Settle from `exit` plus a bounded drain grace, not from `close` alone.** Listen to both. `close` still settles immediately when it arrives (the common case, all output read). On `exit`, record the code and signal and arm a short grace timer (`CLI_STDIO_DRAIN_GRACE_MS`, 500 ms). If `close` has not arrived when the timer fires, yield one `setImmediate` (so a stalled event loop still reads output already in the pipe) and settle using the recorded exit status and the output read so far. The outcome logic (oversize → timeout → cancelled → non-zero exit → success) moves into one `settleFromExit(code, signal)` used by both paths.
   - *Alternative: settle on `exit` immediately.* Rejected: `exit` can precede the last `data` events, so a successful CLI could lose the tail of its output.
   - *Alternative: settle on terminate after a fixed timer, ignoring exit.* Rejected: it reports a timeout before the CLI is known to be gone, and does nothing for a CLI that exits on its own while a helper holds the pipes.
   - *Alternative: spawn detached and kill the process group.* Rejected for this change (see Non-Goals); it changes signal and session semantics for every provider and is not portable.
2. **Destroy the stdio streams when the request settles.** `finish()` calls `destroy()` on stdin, stdout and stderr. Our read ends close, the helper's later writes get EPIPE in the helper (not in the server), and no handle keeps the server's event loop or the stream listeners alive. Stream `error` events after destroy are already ignored on stdin; add no-op error listeners on stdout and stderr so a late error cannot become an uncaught exception.
3. **The exit fixes the outcome.** In the `exit` handler, clear the request timeout and remove the abort listener, so a timeout or cancellation that lands during the drain grace cannot rewrite a CLI that already exited 0. Oversize detection keeps running during the grace, since output past the cap is still a refused result.
4. **Spawn failure needs no `exit`.** On ENOENT Node emits `error` and `close` but no `exit`; the existing `error` → `finish` path settles it. `finish` clears the grace timer and destroys the streams on every path, so no path depends on `exit` alone.
5. **The force-kill timer stays as is.** SIGKILL after 250 ms guarantees the direct child exits, so `exit` always arrives after `terminate()`; together with the grace timer that bounds settlement at roughly 250 ms + 500 ms after a timeout or cancel.

## Risks / Trade-offs

- [A helper the CLI left behind keeps running after the request settles] → Unchanged from today (it already outlives the kill); now it no longer blocks the request. Its writes fail with EPIPE once our ends are destroyed, which normally ends it.
- [A pipe drain longer than 500 ms after exit could truncate a successful result] → Only reachable when a helper holds the pipes open, which today hangs the request forever. Data the CLI wrote before it exited is already in the kernel pipe buffer and is read within a few event-loop turns; the success test asserts the full output arrives. A truncated plain-text title is not detectable by parsing, so this bound is the accepted trade-off.
- [A helper that writes during the drain grace adds to the CLI's output, and can push it over the cap] → The grace is at most 500 ms and only exists when a helper holds the pipes; oversize still means the server refused more output than it allows. Accepted.
- [Windows] → `exit` and stream `destroy()` behave the same on Windows, so the fix applies unchanged; the helper-holding tests run on Linux and macOS CI only.

## Follow-ups (out of scope)

- `kill()` failures surface as an untyped `error`; per-chunk `toString('utf8')` can split a multibyte character across chunks. Both predate this change.

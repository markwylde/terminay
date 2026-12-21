## Context

`resolveTerminalForegroundProcess` runs `ps` through `execFile` with an `AbortSignal`. `observeFresh` in `createForegroundObserver` aborts the sample in flight so a close or quit prompt sees current state. On abort, `execFile` destroys the child's stdout and stderr synchronously.

Node's `onStreamRead` handles a read like this: with `nread > 0` and a live stream it pushes the data; otherwise any value but zero or end-of-file is treated as an error code. A positive `nread` on a destroyed stream therefore reaches `new ErrnoException(nread)`, which throws `ERR_OUT_OF_RANGE`. The number is the byte count of the read.

Destroying a socket normally removes its read callback first, so this needs the destroy to happen after `onStreamRead` is entered and before it looks at the stream. V8 services inspector requests at function entry, so a `Runtime.evaluate` can run there. Playwright's `electronApp.evaluate` is one, and `waitUntilBusy` uses it to call the foreground observation repeatedly. That is the CI crash. Aiming evaluations at that point reproduces the same stack within 100 ms on Node 24 and on Electron's Node. No path to it without an inspector is known.

## Goals / Non-Goals

**Goals:**

- Abandoning a query cannot destroy a stream that is being read.
- Callers still see an abandoned query fail at once.

**Non-Goals:**

- Swallowing `ERR_OUT_OF_RANGE` or any other uncaught exception. The fatal handler is unchanged.
- Changing when observations are requested or replaced.
- Changing child processes that are not host queries. The extension installer worker (`npmClient.ts`) still gives `execFile` a signal: it is one install at a time with its own SIGKILL deadline and error codes, and aborting it under a debugger keeps the hazard. Every other caller that passes a signal uses `spawn`, which stops the process on abort without destroying its pipes.
- Merging the Desktop and server copies of the working-directory lookup, or changing what each returns when it fails.
- Killing a query process that ignores SIGTERM. That is unchanged.
- Changing `execFile`'s own `timeout`, which the macOS host statistics use to keep the output so far. It destroys the pipes from a timer, which cannot run inside a read.

## Decisions

**Stop the process, not the pipe.** A shared `runHostQuery(command, args, options)` calls `execFile` without the signal. On abort it rejects the caller with `signal.reason` and calls `child.kill()`, which only sends a signal. A signal that is already aborted rejects before anything starts. The abort listener is removed when the process ends, so a long-lived signal keeps nothing. The pipe then reaches end-of-file by itself and Node closes it from its own callback.

- Alternative: defer the abort with `setImmediate`. It also works, but keeps the destroy and delays stopping the process.
- Alternative: defer inside the test hook only. It would leave the hazard for any other debugger request.
- Alternative: ignore this error in the fatal handler. It hides real faults and leaves the stream half-destroyed.

**One function in server-core.** The Desktop and server modules, the macOS process table and the macOS host statistics each made their own `execFile` call with a signal. Sharing one crosses no new boundary: they are in server-core or already import from it, and it runs only the fixed commands they pass. A failure carries the output so far, which the host statistics reader uses.

**The test drives a real inspector.** It runs the bundled observer and resolver in a child process with `--inspect` on a loopback port. Each evaluation acts only when its stack shows it is inside `onStreamRead`, which makes a rare race happen in every run.

## Risks / Trade-offs

- [A query process that ignores SIGTERM keeps its pipe open until it exits] → The caller is already released and the output is bounded by `execFile`'s buffer limit. The commands are `ps`, `pgrep`, `readlink` and `lsof`.
- [The test depends on the name of a Node internal function] → It stops after a bounded number of samples and reports how many evaluations landed, so it cannot pass, or hang, without testing anything.

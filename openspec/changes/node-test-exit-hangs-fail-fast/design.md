## Context

CI's Workspace tests job runs `turbo run test:ci`. For server-core that is `node --test --test-force-exit --test-timeout=120000 --test-concurrency=6 test/*.test.mjs`. Each test file runs in its own Node process. On 2 of 3 runs of PR #1296, `test/bot-sources.test.mjs` never finished. ci-watchdog showed its process at 0% CPU with three threads (`MainThread`, one `V8Worker`, `SignalInspector`), all in `futex_do_wait`. The process could not write a diagnostic report, because that needs the JavaScript thread.

### Reproduction and root cause

Three full server-core suites ran at once in a loop on unchanged code, each bounded with `timeout 240`. A side watcher attached `gdb` to any `bot-sources.test.mjs` process older than 90 s. The second iteration hung (exit 124), and the stack was:

```
MainThread  node::Environment::Exit -> DefaultProcessExitHandlerInternal
            -> NodePlatform::Shutdown -> WorkerThreadsTaskRunner::Shutdown -> uv_thread_join
V8Worker    MaglevConcurrentDispatcher::JobTask::Run -> MaglevCompiler::Compile
            -> MaglevCodeGenerator::BuildCodeObject -> LocalFactory::AllocateRaw
            -> HeapAllocator::AllocateRawWithRetryOrFailSlowPath
            -> CollectionBarrier::AwaitCollectionBackground   (waits for a GC on the main thread)
```

`--test-force-exit` ends each file with `process.exit()`. Node's exit handler shuts down the platform and joins its worker threads before it tears down the isolate. A background Maglev compile that runs out of heap at that moment asks the main thread for a GC and waits for it. The main thread is waiting for that worker to finish. Neither can proceed. Every Node process that exits through `process.exit()` while a concurrent Maglev job is allocating can hit this. It is a Node/V8 bug, not a bug in Terminay code.

`bot-sources.test.mjs` hits it often because of one test, "stderr is bounded while read and a partial first line is dropped". It writes 120,000 small multibyte lines, about 3 MiB, one `write()` at a time. That makes the test's loop and the source runner's stderr handler hot enough for Maglev to compile them. It also fills the heap with short-lived strings and buffers. The file's only later test takes microseconds, so the process exits while a compile is still running and a GC is due.

## Goals / Non-Goals

**Goals:**

- Remove this file's trigger, so its hang rate under the issue's loop drops to zero.
- Make any server-core test file that hangs while exiting fail in about 30 seconds with thread diagnostics, instead of holding the job for 10 minutes with no stack.

**Non-Goals:**

- Fixing the Node/V8 shutdown deadlock itself (upstream).
- Changing `--test-force-exit`, which AGENTS.md requires on every `node --test` run.
- Rolling the watchdog out to every workspace package in this change.

## Decisions

### Rewrite the stderr test's input, not its assertions

The test writes 48 identical filler blocks of about 64 KiB each, built with `String.prototype.repeat`. It then writes 200 distinct numbered lines in five chunks of 40, ending with `línea 119999 — ünïcödé\n`. Each of those chunks is smaller than the 4 KiB tail, so the tail is assembled across writes. It still delivers about 3 MiB of multibyte text and still checks the 4 KiB bound, the dropped partial first line and the last line. It now also computes the exact tail it expects from the bytes it wrote. It asserts that the 4 KiB cut falls mid-line, so the partial-line drop is really exercised. With about 50 writes instead of 120,000, neither the test nor the runner's stderr handler becomes hot enough for Maglev to compile, and far less garbage is allocated.

*Alternatives:* V8 flags such as `--no-maglev`, `--concurrent-maglev-max-threads`, or `--single-threaded` for the test processes. These were rejected. They hide the trigger for every file, change JIT behaviour away from production, and still leave a hang possible through TurboFan.

### Preloaded exit watchdog: pipe EOF plus a one-shot deadline

`scripts/test-exit-watchdog.mjs` is loaded with `--import ../../scripts/test-exit-watchdog.mjs`. The path needs no shell expansion, so the scripts still work under cmd.exe on Windows. It resolves against the package directory, which is the working directory of the runner and of every test-file process. `node --test` passes its `execArgv` on, so each test-file process loads the module too. When the module loads, it:

1. In a test-file process, removes its own `--import` from `process.execArgv`. `child_process.fork()` copies `process.execArgv` by default, so processes that a test forks never load the watchdog. They also never resolve its relative path from another working directory. They include the extension child in `service-cgroup.test.mjs`, which must load nothing before it gives up the server's protection.
2. Arms only when `process.platform === 'linux'` and `NODE_TEST_CONTEXT` is set. The test runner sets that variable only in test-file processes. The runner process itself and other platforms are left alone, because the watchdog relies on `/bin/sh`, `/proc` and `timeout`.
3. Adds one `process.once('exit')` listener. That listener `spawn`s a detached `/bin/sh` whose stdin is a pipe from the test process, then `unref`s it. `spawn` is synchronous at the libuv level, so it works inside an `exit` listener. Node opens the pipe close-on-exec, so only the test process holds its write end.

The shell runs `timeout "$grace" cat >/dev/null`. When the test process dies, for any reason, the kernel closes the write end. `cat` sees EOF and the shell exits silently. That is an OS event, not a check on a timer. The only timer is the one-shot deadline that ADR-0028 allows. There is no pid-reuse window: the deadline fires only while the pipe is still open, which means the original process is still alive. `timeout` exits 0 when `cat` saw EOF. It exits 126 or 127 when there is no usable `timeout`, and then the shell stays out of the way. Any other status means the deadline fired: 124 for GNU coreutils, 143 for BusyBox. The shell then writes to the inherited stderr:

- the pid;
- each thread's `comm`, state and `wchan` from `/proc/<pid>/task`;
- `timeout -k 5 20 gdb -p "$pid" -batch -ex "thread apply all bt 40"`, when `gdb` exists. If `gdb` fails, stalls, ignores `SIGTERM` or is refused, the shell carries on within 25 s.

It then sends `SIGKILL`. The shell starts with `set +e`, so no failing diagnostic step can skip the kill. It runs with a minimal environment (`PATH`, captured when the watchdog loads, and `LC_ALL=C`). A test that changes `PATH`, or exports shell options such as `errexit`, therefore cannot disarm it. The test runner reports a file whose process died on a signal as failed, so the run fails with the file named. The grace period is 30 seconds. `TERMINAY_TEST_EXIT_GRACE_SECONDS`, a positive integer validated in Node and passed as a positional argument, overrides it for the watchdog's own test. Turbo does not pass that variable through, so CI always uses 30 s. A normal exit takes milliseconds after `process.exit()`.

*Why a separate process:* once the main thread is blocked in native code, nothing inside the process can run JavaScript. Worker threads have already been stopped by then, and timers and signal handlers never fire. Only another process can observe and end the hang.

*Alternatives:* a once-a-second `kill -0` poll, rejected under ADR-0028 because the pipe gives an exit event. A `timeout` around the whole `node --test` command, which gives no per-file diagnosis and still waits as long as its bound. A per-file wrapper runner, which duplicates `node --test`'s scheduling and reporting.

*Boundary:* this is test tooling only. The shell signals only the process whose pipe it holds, and reads only that process's `/proc` entries. It runs no product code and is never shipped.

## Risks / Trade-offs

- [A slow machine needs more than 30 s to exit a healthy file] → Exit after `process.exit()` does no JavaScript work and takes milliseconds. 30 s is orders of magnitude above that and far below the 10-minute job limit.
- [Extra processes per test-file exit] → Each of the roughly 400 server-core test files, run 6 at a time, adds an `sh`, a `timeout` and a `cat` that live only until the file's process is gone.
- [`gdb` is absent, or ptrace is refused, which is the default in a Docker job without `CAP_SYS_PTRACE`] → The `/proc` thread states always print. The native stack is best-effort and bounded at 20 s.
- [A test that inspects `process.execArgv` sees it without the watchdog] → Only the preload's own flag is removed, which is the point of removing it.
- [Other packages can still hit the Node bug] → The script is shared at `scripts/` and can be adopted per package by adding the same `--import`.

## Migration Plan

None. The change affects test commands only. To roll back, revert the commit.

## Open Questions

None.

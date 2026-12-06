## Context

`scripts/mcp-cli-real-compat.test.mjs` runs as the entrypoint of a throwaway
container (`docker run --rm --init --network none`). Its last check runs
`agy -p` with `spawnSync` and `HOME`/`cwd` set to `<work>/agy-probe-home`.
`spawnSync` returns when agy exits, but agy can leave children (a detached
helper or a delayed flush) that keep writing under
`agy-probe-home/.gemini/antigravity-cli`. The `finally` block then runs
`rm(workDirectory, { recursive: true, force: true })`. Node's recursive `rm`
empties a directory and calls `rmdir`; a file created in between makes `rmdir`
fail with `ENOTEMPTY`, and that rejection replaces the test's success.

Reproduced locally on unchanged code with a `node --test` suite that starts a
detached writer (cwd inside the probe home) creating files in
`.gemini/antigravity-cli` during cleanup: cleanup rejects with exactly the CI
error.

The cleanup module runs in two places: inside the disposable compatibility
container, and in its unit suite under `npm run smoke` on CI runners and
developer machines. The process-signalling step therefore has to be safe on a
shared host, which bounds the matching rules below. No product security
boundary is crossed: this is test-harness code.

## Goals / Non-Goals

**Goals:**
- Cleanup never turns a passing compatibility run into a failure, and never
  hides a failing one.
- Leftover client processes are ended before removal, so removal normally
  succeeds and the result is clean.
- Cleanup is bounded in time.

**Non-Goals:**
- Changing what the compatibility test asserts.
- Generic process supervision for other test suites.

## Decisions

1. **End processes rooted in the work directory, then remove with retries.**
   Resolve the work directory and the guarded paths with `realpath` (macOS
   temp dirs are symlinks), and refuse to reap or remove the filesystem root,
   the home directory or the temp root itself. On Linux, list `/proc`, and for
   each numeric PID other than the current process and PID 1 read
   `/proc/<pid>/cwd` and the targets of `/proc/<pid>/fd/*`. A process matches
   when any of those equals the root or starts with `root + '/'` (so
   `<work>-other` never matches).
   Send `SIGKILL` to matches, wait briefly, and rescan until a scan finds none,
   for at most 10 rounds, since a child can fork between scan and kill. Every
   read and signal error (`ENOENT`, `EACCES`, `ESRCH`, `EPERM`) skips that
   process; a missing `/proc` makes reaping a no-op.
   Then call `rm` with `maxRetries: 5, retryDelay: 100` (Node's linear backoff,
   about 1.5 s worst case), which Node applies to `ENOTEMPTY`, `EBUSY`, `EPERM`.
   - *Alternative: retries only.* Rejected as the sole fix: a writer that keeps
     going defeats any retry budget, which the reproduction shows.
   - *Alternative: kill agy's process group.* `spawnSync` cannot start a new
     process group, and detached children leave the group anyway.
   - *Alternative: match by command line (`pkill agy`).* Fragile against
     helper names, and on a shared host it can hit someone else's agy.
   - *Alternative: match `HOME` in `/proc/<pid>/environ`.* A helper can reset
     its environment; open files and cwd are what actually block removal.

2. **Clients run from a directory inside the work directory.** `runClient`
   sets `cwd: <work>/cwd`, matching how the agy probe already runs inside its
   own home, so any child a client leaves behind is traceable to the work
   directory even if it holds no file open at that instant. It is not the
   clients' `HOME`, so project-scoped configuration never aliases user
   configuration.

3. **Cleanup failure warns instead of throwing.** After reaping and retries, a
   remaining error is written to stderr as a warning naming the directory and
   the error, and cleanup resolves. Processes it had to end are also listed in
   a warning (PID and command line), so a client that starts leaving writers
   behind stays visible in the job log while the job stays green. The container is removed by `--rm`, so a
   leftover directory cannot leak into later runs. Assertion failures are
   thrown from the `try` body and propagate unchanged, because cleanup no
   longer throws from `finally`.

4. **Cleanup lives in its own module with a unit suite.** `removeWorkDirectory`
   in `scripts/mcp-cli-real-cleanup.mjs` takes optional `warn`, `remove`,
   `retryDelay` and `procRoot` hooks so tests can force each path
   deterministically. The late-writer and sibling-safety tests need a `/proc` that
   shows other processes' links, probed with a child process, and skip
   elsewhere; the warning, inspection-failure and assertion-propagation
   tests run everywhere. The suite, and the container contract test (which now
   asserts the module is copied into the image and used in `finally`), run in
   `npm run smoke` and in `test:mcp-install`.

## Risks / Trade-offs

- [Killing a process the test did not start] → Only processes whose cwd or
  open files are inside the freshly created `mkdtemp` directory are signalled,
  with separator-bounded matching, never self or PID 1; nothing else has a
  reason to be there.
- [A writer that holds no file and runs elsewhere still races] → Bounded
  retries absorb short races; the warning keeps the job's result correct.
- [A real cleanup bug hidden by the warning] → The warning is printed in the
  job log with the directory and error, so it stays visible.
